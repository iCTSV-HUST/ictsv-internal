import { error, json, type RequestHandler } from '@sveltejs/kit';
import { SIGHTENGINE_API_SECRET, SIGHTENGINE_API_USER } from '$app/env/private';

const maxImageSize = 20 * 1024 * 1024;

type SightengineResponse = {
	status?: string;
	error?: {
		type?: string;
		message?: string;
	};
	type?: {
		ai_generated?: number;
	};
};

function sanitizeProviderDetails(details: string, apiUser: string, apiSecret: string) {
	return details
		.replaceAll(apiSecret, '[redacted]')
		.replaceAll(apiUser, '[redacted]')
		.slice(0, 500);
}

function rateLimitResponse(retryAfter: string | null) {
	const retrySeconds = retryAfter && /^\d+$/.test(retryAfter) ? retryAfter : '5';
	return json(
		{ message: 'Sightengine giới hạn số lượt; hệ thống sẽ thử lại sau.' },
		{ status: 429, headers: { 'Retry-After': retrySeconds } }
	);
}

async function detectImageType(image: File): Promise<string | null> {
	const bytes = new Uint8Array(await image.slice(0, 12).arrayBuffer());

	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (
		bytes.length >= 12 &&
		String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
		String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
	) {
		return 'image/webp';
	}
	if (
		bytes.length >= 6 &&
		(String.fromCharCode(...bytes.slice(0, 6)) === 'GIF87a' ||
			String.fromCharCode(...bytes.slice(0, 6)) === 'GIF89a')
	) {
		return 'image/gif';
	}

	return null;
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const user = locals.currentUser;
	if (!user) {
		return error(401, 'Unauthorized');
	}
	if (!user.active || !user.departments.includes('Mảng Kiểm duyệt')) {
		return error(403, 'Bạn không có quyền kiểm tra ảnh');
	}

	const apiUser = platform?.env.SIGHTENGINE_API_USER || SIGHTENGINE_API_USER;
	const apiSecret = platform?.env.SIGHTENGINE_API_SECRET || SIGHTENGINE_API_SECRET;
	if (!apiUser || !apiSecret) {
		return error(503, 'Chưa cấu hình dịch vụ kiểm tra ảnh AI');
	}

	const contentLength = Number(request.headers.get('content-length'));
	if (Number.isFinite(contentLength) && contentLength > maxImageSize) {
		return error(413, 'Ảnh vượt quá dung lượng cho phép');
	}

	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return error(400, 'Dữ liệu ảnh không hợp lệ');
	}

	const image = formData.get('image');
	if (!(image instanceof File)) {
		return error(400, 'Thiếu file ảnh trong trường image');
	}
	if (image.size === 0 || image.size > maxImageSize) {
		return error(413, 'Dung lượng ảnh không hợp lệ');
	}

	let imageType: string | null;
	try {
		imageType = await detectImageType(image);
	} catch (err) {
		console.error('Failed to inspect uploaded image', err);
		return error(400, 'Không đọc được dữ liệu ảnh');
	}
	if (!imageType) {
		console.warn('Rejected unsupported image format', {
			contentType: image.type || 'unknown',
			size: image.size
		});
		return error(415, 'Định dạng ảnh không hỗ trợ (chỉ nhận JPEG, PNG, WebP hoặc GIF)');
	}

	const providerForm = new FormData();
	providerForm.append(
		'media',
		new File([image], image.name || 'image', { type: imageType }),
		image.name || 'image'
	);
	providerForm.append('models', 'genai');
	providerForm.append('api_user', apiUser);
	providerForm.append('api_secret', apiSecret);

	let providerResponse: Response;
	try {
		providerResponse = await fetch('https://api.sightengine.com/1.0/check.json', {
			method: 'POST',
			body: providerForm,
			signal: AbortSignal.timeout(15_000)
		});
	} catch (err) {
		console.error('Sightengine request failed', err);
		return error(502, 'Không thể kết nối dịch vụ kiểm tra ảnh AI');
	}

	if (!providerResponse.ok) {
		let providerDetails = '';
		try {
			providerDetails = await providerResponse.text();
		} catch (err) {
			console.error('Could not read Sightengine error response', err);
		}

		console.error(
			'Sightengine request failed',
			providerResponse.status,
			sanitizeProviderDetails(providerDetails, apiUser, apiSecret)
		);
		if (providerResponse.status === 429) {
			return rateLimitResponse(providerResponse.headers.get('retry-after'));
		}
		if (providerResponse.status === 401 || providerResponse.status === 403) {
			return error(502, 'Sightengine từ chối credentials; hãy kiểm tra API user/secret.');
		}
		return error(502, 'Dịch vụ kiểm tra ảnh AI trả về lỗi');
	}

	let result: SightengineResponse;
	try {
		result = (await providerResponse.json()) as SightengineResponse;
	} catch {
		return error(502, 'Phản hồi từ dịch vụ kiểm tra ảnh AI không hợp lệ');
	}

	const score = result.type?.ai_generated;
	if (result.status !== 'success' || typeof score !== 'number' || score < 0 || score > 1) {
		const providerDetails = result.error
			? `${result.error.type ?? ''} ${result.error.message ?? ''}`.trim()
			: '';
		console.error(
			'Sightengine returned an invalid AI detection result',
			sanitizeProviderDetails(providerDetails, apiUser, apiSecret)
		);
		if (/rate.?limit|quota|limit exceeded/i.test(providerDetails)) {
			return rateLimitResponse(null);
		}
		return error(502, 'Không đọc được kết quả kiểm tra ảnh AI');
	}

	return json({ score });
};

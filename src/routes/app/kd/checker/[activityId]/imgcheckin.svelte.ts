import toast from 'svelte-french-toast';
import dayjs from 'dayjs';
import pAll from 'p-all';

import { kdData, type KDCTSVDataRequired } from '../kddata.svelte';
import { tableData } from './maintabledata.svelte';

const unchangedData: KDCTSVDataRequired = {
	AId: '',
	TokenCode: '',
	UserName: ''
};

const aiDetectionIntervalMs = 2000;
const aiDetectionMaxRetries = 3;

function delay(milliseconds: number) {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function setupInfo() {
	unchangedData.AId = kdData.AId;
	unchangedData.TokenCode = kdData.TokenCode;
	unchangedData.UserName = kdData.UserName;

	return unchangedData.AId != '' && unchangedData.TokenCode != '' && unchangedData.UserName != '';
}

async function getImage(mssv: string) {
	try {
		const response = await fetch(
			`https://ctsv.hust.edu.vn/api-t/UploadFile/CTSV/Download?UserName=${unchangedData.UserName}&AId=${unchangedData.AId}&TokenCode=${unchangedData.TokenCode}&UserCode=${mssv}`
		);

		if (!response.ok) {
			toast.error(`Không có ảnh ${mssv}!`);
			return null;
		}

		return await response.blob();
	} catch (err) {
		const e = err as Error;
		console.error(e);
		toast.error(e.message);
		return null;
	}
}

async function detectAiGeneratedImage(image: Blob): Promise<number> {
	for (let attempt = 0; ; attempt++) {
		const formData = new FormData();
		formData.append('image', image, 'image');

		const response = await fetch('/api/kd/ai-image-check', {
			method: 'POST',
			body: formData
		});
		if (response.status === 429 && attempt < aiDetectionMaxRetries) {
			const retryAfterHeader = response.headers.get('Retry-After');
			const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
			const retryDelay = Number.isFinite(retryAfterSeconds)
				? retryAfterSeconds * 1000
				: Math.min(5000 * 2 ** attempt, 60_000);
			await response.body?.cancel();
			await delay(retryDelay);
			continue;
		}

		if (!response.ok) {
			let reason = `HTTP ${response.status}`;
			try {
				const body = (await response.json()) as { message?: unknown };
				if (typeof body.message === 'string') {
					reason = body.message;
				}
			} catch {
				// Keep the HTTP status when the server does not return JSON.
			}
			throw new Error(`AI image detection failed: ${reason}`);
		}

		const result = (await response.json()) as { score?: unknown };
		if (
			typeof result.score !== 'number' ||
			!Number.isFinite(result.score) ||
			result.score < 0 ||
			result.score > 1
		) {
			throw new Error('AI image detection returned an invalid score');
		}

		return result.score;
	}
}

async function getCheckin(mssv: string) {
	type CheckinType = {
		Longitude: number;
		Latitude: number;
		CheckInTime: string;
		CheckInAddress: string;
	};

	const jsonStr = JSON.stringify({
		UserCode: mssv,
		AId: unchangedData.AId,
		Signature: 'sample string 5',
		TokenCode: unchangedData.TokenCode,
		UserName: unchangedData.UserName
	});

	try {
		const response = await fetch(
			'https://ctsv.hust.edu.vn/api-t/Activity/GetUserCheckInActivity',
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json'
				},
				body: jsonStr
			}
		);

		if (!response.ok) {
			toast.error('Không lấy được checkin!');
			return {
				coords: [],
				addresses: ''
			};
		}

		const checkinResult: { UserCheckInActivityLst: CheckinType[] } = await response.json();

		if (checkinResult.UserCheckInActivityLst.length === 0) {
			// toast.error("Không có checkin!");
			return {
				coords: [],
				addresses: 'Không có checkin.'
			};
		}

		let coords: number[][] = [];
		let addresses = '';

		checkinResult.UserCheckInActivityLst.forEach((checkin) => {
			// const newObj: CheckinType = {
			// 	time: checkin.CheckInTime,
			// 	coords: [checkin.Longitude, checkin.Latitude]
			// };

			coords.push([checkin.Longitude, checkin.Latitude]);
			addresses +=
				dayjs(checkin.CheckInTime, 'YYYY-MM-DD HH:mm:ss').format('DD/MM HH:mm') +
				' - ' +
				checkin.CheckInAddress +
				'\n';
		});

		return {
			coords,
			addresses
		};
	} catch (err) {
		const e = err as Error;
		console.error(e);
		toast.error(e.message);

		return {
			coords: [],
			addresses: ''
		};
	}
}

function setupRows() {
	const total = tableData.displayRows.length;
	for (let i = 0; i < total; i++) {
		const row = tableData.rows[tableData.displayRows[i].index];

		if (!row.hasOwnProperty('imageAsset')) {
			row.imageAsset = '';
		}

		if (!row.hasOwnProperty('coords')) {
			row.coords = [];
		}
		// document.getElementById(`row-${index}`)?.classList.add("error-down-img", "error-down-checkin");
	}
}

type BlobImage = {
	mssv: string;
	image: Blob;
};

export class Downloader {
	progress = $state(-1);
	total = 0;
	#blobStorage: BlobImage[] = [];
	#aiCheckFailures = 0;
	#firstAiCheckFailure = '';

	async downloadAllImgsAndCheckins(checkAi = false) {
		setupRows();
		if (!setupInfo()) {
			toast.error('Setup not correct! Please go back and try again.');
			return;
		}

		this.progress = 0;
		this.#blobStorage = [];
		this.#aiCheckFailures = 0;
		this.#firstAiCheckFailure = '';

		const toDownloadList: Array<() => Promise<void>> = [];
		const detectionTasks: Array<() => Promise<void>> = [];
		const rows = tableData.displayRows;
		const detectionCount = checkAi
			? rows.filter((row) => !Object.hasOwn(row, 'imageAsset') || row.imageAsset === '')
					.length
			: 0;

		for (const row of rows) {
			if (!row.hasOwnProperty('imageAsset') || row.imageAsset === '') {
				toDownloadList.push(async () => {
					const downloadedBlob = await getImage(row.UserCode);

					if (downloadedBlob != null) {
						this.#blobStorage.push({
							mssv: row.UserCode,
							image: downloadedBlob
						});

						row.imageAsset = URL.createObjectURL(downloadedBlob);
						if (checkAi) {
							detectionTasks.push(async () => {
								try {
									const score = await detectAiGeneratedImage(downloadedBlob);
									row.aiImageDetection = { status: 'complete', score };
								} catch (err) {
									console.error('AI image detection failed', err);
									row.aiImageDetection = { status: 'failed' };
									this.#aiCheckFailures += 1;
									if (!this.#firstAiCheckFailure) {
										this.#firstAiCheckFailure =
											err instanceof Error ? err.message : String(err);
									}
								} finally {
									this.progress += 1;
								}
							});
						}
					}

					this.progress += 1;
					if (downloadedBlob === null) {
						this.progress += 1;
					}
				});
			}

			if (!row.hasOwnProperty('coords') || row.coords?.length === 0) {
				toDownloadList.push(async () => {
					const { coords, addresses } = await getCheckin(row.UserCode);
					row.coords = coords;
					row.addresses = addresses;
					this.progress += 1;
				});
			}
		}

		this.total = toDownloadList.length + detectionCount;
		await pAll(toDownloadList, { concurrency: 10 });
		await pAll(
			detectionTasks.map((task) => async () => {
				await delay(aiDetectionIntervalMs);
				await task();
			}),
			{ concurrency: 1 }
		);

		if (this.#aiCheckFailures > 0) {
			toast.error(
				`Không kiểm tra được ảnh AI của ${this.#aiCheckFailures} thành viên. ${this.#firstAiCheckFailure}`
			);
		}
	}

	async zipAllImgs() {}
}

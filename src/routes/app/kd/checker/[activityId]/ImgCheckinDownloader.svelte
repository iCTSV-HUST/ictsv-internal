<script lang="ts">
	let { disabled = false } = $props();
	let checkAi = $state(false);

	import { Downloader } from './imgcheckin.svelte';
	import ProgressBar from './ProgressBar.svelte';

	const myDownloader = new Downloader();
</script>

<div class="flex flex-col items-start">
	<button
		class="join-item btn btn-success border-2"
		onclick={() => myDownloader.downloadAllImgsAndCheckins(checkAi)}
		{disabled}
	>
		Tải ảnh & checkin
	</button>
	<label class="label cursor-pointer gap-2">
		<input type="checkbox" class="checkbox checkbox-sm" bind:checked={checkAi} {disabled} />
		<span class="label-text">Kiểm tra ảnh AI</span>
	</label>
</div>

<ProgressBar progressCurrent={myDownloader.progress} progressTotal={myDownloader.total} />
<!-- Multiplied by 2 because we have both checkin and download event -->

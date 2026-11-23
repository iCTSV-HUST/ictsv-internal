# ictsv-internal

Internal tools for iCTSV

## Development guide

1. Make sure you have NodeJS installed with an package manager. This repo uses `pnpm` because we ran out of disk space with `npm`. If you don't have `pnpm` installed, follow the instructions [here](https://pnpm.io/installation).
2. Clone the repo
3. Download [Pocketbase](https://pocketbase.io/docs/). Then follow the instructions to install it on your machine.
4. Copy `pb_migrations/` folder from the repo to your Pocketbase directory.
5. Spin up a Powershell/Bash session from Pocketbase folder and run `pocketbase serve`. Setup your environment by copying the link after `Server started at ` (e.g. `http://127.0.0.1:8090`) and pasting it into both `PUBLIC_POCKETBASE_URL` and `PB_URL` in `.env.example`. Then rename it to `.env`
6. Finally, install required dependencies and run:

```sh
pnpm i
pnpm dev --open
```

## AI-generated image detection

The KD checker uses Sightengine's [`genai` model](https://sightengine.com/docs/ai-generated-image-detection) to produce an advisory AI-generated score for newly downloaded images. The image is sent to Sightengine for analysis; the result does not automatically change an activity's approval status.

Configure `SIGHTENGINE_API_USER` and `SIGHTENGINE_API_SECRET` in `.env` for `pnpm dev` or as secrets in the Cloudflare Pages project settings for each environment, then redeploy. For local `wrangler pages dev`, put them in the ignored `.dev.vars` file:

```dotenv
SIGHTENGINE_API_USER=your_api_user
SIGHTENGINE_API_SECRET=your_api_secret
```

The server-side `/api/kd/ai-image-check` endpoint requires an active member of the Mảng Kiểm duyệt department. Do not put these credentials in client-side code or commit them. Review Sightengine's current data-processing and retention terms before enabling the integration for production member photos.

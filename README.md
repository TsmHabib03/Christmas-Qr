# Christmas Wallet Gifts

A Christmas adaptation of the original Sakura QR scene. Choose GCash, Maya, or MariBank to change the wrapping on one gift. Drag to rotate it, then tap the gift or press Enter or Space while focused to reveal the selected wallet's local payment image. There is no payment processing or external QR service.

The [Grab3D Christmas Gift Box](https://grab3d.com/models/props/gift-box/) is licensed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The bundled GLB retains the original body and lid pivots and uses 1024px PBR textures. Its custom vertex attribute `_GIFTREGION` masks paper in red and ribbon and bow in green. The upstream download lacks this attribute. Keep the prepared file when changing the wallet colors or logos.

The [Christmas Tree](https://grab3d.com/models/nature/christmas-tree/), [Snowman](https://grab3d.com/models/props/snowman/), and [Christmas Lamp Post](https://grab3d.com/models/city/christmas-lamp-post/) are also Grab3D CC0 1.0 models bundled in `public/models`. The gift, lid, pine and snowman WebPs are renders of the bundled models. The red bow is a separate 3D render. On touch devices, the preview opens immediately and dragging loads the interactive scene.

The snowy pad turns from the gift's current angle to face the viewer. On sample codes, raised blocks spread from the center and settle into a flat SVG. Decorations stay outside the white scan area. Custom QR images turn with the pad and retain their original pixels. Reduced motion keeps the snow still and skips the reveal. Berkshire Swash and Nunito Sans are bundled with their licenses in `src/fonts`.

## Run locally

Use Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

For checks: `npm run lint` and `npm run build`.

## Personalize

Edit `src/config/giftConfig.ts` for the displayed `qrRecipient` and `qrPhone`, wallet names, colors, logos, QR paths and visibility. Check the example name and phone number before publishing. Those fields do not change the encoded data. If you change the wrapping or logo, also replace the matching `gift-<id>.webp` and `lid-<id>.webp` previews. The wallet selection buttons and scene follow the visible wallets in this file. The logo artwork in `public/assets` came from the supplied files.

## Add payment QR images

The default `demoQr: true` mode encodes plain sample text and cannot accept payments. Set `demoQr` to `false` in `src/config/giftConfig.ts` to display your own original PNG images from these paths.

- `public/qr/gcash.png`
- `public/qr/maya.png`
- `public/qr/maribank.png`

Without an image, the gift reveals a clearly labeled placeholder. Each original PNG is displayed without regenerating the code. Test all three with the relevant wallet app on a real device before sharing. Anyone who can access a deployed site can see and download its public QR images.

## Optional music

Provide your own authorized audio file. If it already contains the desired first 17 seconds, place it at `public/audio/christmas-in-our-hearts.mp3`. To make a local 17-second copy of an authorized source with FFmpeg:

```sh
ffmpeg -i "path/to/your-authorized-source.mp3" -t 17 -vn "public/audio/christmas-in-our-hearts.mp3"
```

The first gift tap or the music button starts the clip. Web Audio loops the first 17 seconds or the entire clip if shorter. Muting keeps the music off when reopening the gift. Full recordings belong in the ignored local `audio-sources/` folder. The clip in `public/audio/` is included in the web build. Do not publish an audio file unless you have the necessary rights to do so.

## Deployment

Use npm and commit `package-lock.json` with dependency changes. Keep a single lockfile so Cloudflare detects npm. To reproduce a fresh build locally, run `npm ci` and then `npm run build`.

For Cloudflare Workers, connect the repository root on `main`. Leave the dashboard build command blank and set the deploy command to `npx wrangler deploy`. The Worker name should match `christmas-qr` in `wrangler.jsonc`. Wrangler runs `npm run build` before deploying the static files in `dist`. After `npm ci`, use `npx wrangler deploy --dry-run` to check the build locally.

For Cloudflare Pages, use `npm run build` as the build command and `dist` as the output directory. Rebuild and redeploy whenever a QR or audio file changes. No backend or environment variables are needed for the gift experience.

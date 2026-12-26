# Christmas Wallet Gifts

A Christmas adaptation of the original Sakura QR scene. Choose GCash, Maya, or MariBank to change the wrapping on one gift. Drag to rotate it, then tap the gift or press Enter or Space while focused to reveal the selected wallet's local payment image. There is no payment processing or external QR service.

The [Grab3D Christmas Gift Box](https://grab3d.com/models/props/gift-box/) is licensed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The bundled GLB retains the original body and lid pivots and uses 1024px PBR textures. Its custom vertex attribute `_GIFTREGION` masks paper in red and ribbon and bow in green. The upstream download lacks this attribute. Keep the prepared file when changing the wallet colors or logos.

The [Christmas Tree](https://grab3d.com/models/nature/christmas-tree/), [Snowman](https://grab3d.com/models/props/snowman/), and [Christmas Lamp Post](https://grab3d.com/models/city/christmas-lamp-post/) are also Grab3D CC0 1.0 models bundled in `public/models`. The snow cover, decorations, and snowfall clear before the QR comes into view. Reduced motion keeps the snow still and skips the opening transition.

## Run locally

Use Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

For checks: `npm run lint` and `npm run build`.

## Personalize

Edit `src/config/giftConfig.ts` for wallet names, colors, logos, QR paths, and visibility. The wallet selection buttons and scene follow the visible wallets in this file. The logo artwork in `public/assets` came from the supplied files.

## Add payment QR images

The default `demoQr: true` mode encodes plain sample text and cannot accept payments. Set `demoQr` to `false` in `src/config/giftConfig.ts` to display your own original PNG images from these paths.

- `public/qr/gcash.png`
- `public/qr/maya.png`
- `public/qr/maribank.png`

Without an image, the gift reveals a clearly labeled placeholder. Real images are displayed on the original plinth during the camera transition without generating a replacement QR. Test all three with the relevant wallet app on a real device before sharing. Anyone who can access a deployed site can see and download its public QR images.

## Optional music

Provide your own authorized audio file. If it already contains the desired first 17 seconds, place it at `public/audio/christmas-in-our-hearts.mp3`. To make a local 17-second copy of an authorized source with FFmpeg:

```sh
ffmpeg -i "path/to/your-authorized-source.mp3" -t 17 -vn "public/audio/christmas-in-our-hearts.mp3"
```

The sound button starts playback only after interaction. Web Audio loops from the beginning to the earlier of 17 seconds or the end of the supplied file. Volume is adjustable. No song is included; if the file is absent, the button displays a message. Do not publish an audio file unless you have the necessary rights to do so.

## Deployment

For Cloudflare Pages, connect a GitHub repository, use `npm run build` as the build command, and use `dist` as the output directory. Rebuild and redeploy whenever a QR or audio file changes. No backend or environment variables are needed for the gift experience.

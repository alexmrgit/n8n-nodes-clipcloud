# n8n-nodes-clipcloud

This is an n8n community node for [ClipCloud](https://clipcloud.cliplabs.top/). It turns a text prompt into AI images in 35 styles: photo, anime, watercolor, pixel art, 4K and more.

Every API key gets 25 free images per day. Paid images start at $0.0005.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Example](#example-workflow) · [Resources](#resources)

## Installation

In n8n open **Settings > Community Nodes**, click **Install** and enter `n8n-nodes-clipcloud`.

See the [n8n guide for community nodes](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

1. Get a free API key in the [ClipCloud panel](https://clipcloud.cliplabs.top/panel/) or from the Telegram bot [@clipcloudbot](https://t.me/clipcloudbot). The key starts with `clip-`.
2. In n8n create a **ClipCloud API** credential and paste the key.

Leave **Base URL** as is. Change it to `https://clipcloud-rumirror.clipai.pro` only if the main address is not reachable from your server.

## Operations

**Image**
- **Generate**: makes images from a prompt and waits until they are ready. Each image is a separate output item with `imageUrl`. By default the image is also downloaded as binary data in the `data` field, so you can upload it to WordPress, Google Drive, Telegram and so on.
- **Get**: gets the status or the images of a generation by its ID. Use it together with Generate when **Wait for Result** is off.

**Style**
- **Get Many**: lists all styles with their image sizes.

**Account**
- **Get Balance**: shows the paid balance (in ClipCloud credits) and the free images left today.

Options for Generate: negative prompt, number of images (1 to 10), check interval and timeout.

### Good to know

- Small styles are usually ready in 1 to 5 minutes. Full HD, 4K and upscaled styles can take 15 minutes or more at busy times. The node waits up to 30 minutes by default (up to 60).
- Image links are temporary. Keep **Download Images** on, or save the files in the next node.
- Images blocked by the content filter are not charged. If all images are blocked, the node stops with a clear message.
- English prompts give the best results. Other languages work too.

## Example workflow

**Schedule Trigger > ClipCloud (Generate) > WordPress (Upload media)**

1. ClipCloud: Resource `Image`, Operation `Generate`, Prompt `A cozy cabin in a snowy forest`, Style `HD-HQ`.
2. The next node gets the image in the binary field `data`.

## Compatibility

Tested with n8n 2.x. Needs n8n 1.0 or newer.

## Resources

- [ClipCloud API docs](https://clipcloud.cliplabs.top/docs/)
- [Styles and prices](https://clipcloud.cliplabs.top/pricing/)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
- Support: support@clipcloud.cliplabs.top

## License

[MIT](LICENSE.md)

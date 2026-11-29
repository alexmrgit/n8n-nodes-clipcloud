# n8n-nodes-clipcloud

An n8n community node for [ClipCloud](https://clipcloud.cliplabs.top/). Turn a text prompt into images in 35 styles: photo, anime, watercolor, pixel art, 4K and more. Prompts work in any language.

Every API key gets 25 free images per day. Paid images start at $0.0005.

![ClipCloud](https://clipcloud.cliplabs.top/og/card.jpg)

## Installation

In n8n open **Settings > Community Nodes**, click **Install** and enter `n8n-nodes-clipcloud`. See the [n8n guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

1. Get a free API key in the [ClipCloud panel](https://clipcloud.cliplabs.top/panel/) or from the Telegram bot [@clipcloudbot](https://t.me/clipcloudbot). The key starts with `clip-`.
2. In n8n create a **ClipCloud API** credential and paste the key. Leave **Base URL** as is.

## Free images and top-up

- Every API key gets 25 free images per day in all styles.
- After that, images are paid from the balance of your key. Top up in the [ClipCloud panel](https://clipcloud.cliplabs.top/panel/) or in [@clipcloudbot](https://t.me/clipcloudbot), the same places where you get the key.
- Check what is left with **Account > Get Balance**. When both run out, the node stops with "Not enough balance".

## Operations

| Resource | Operation | What it does |
|---|---|---|
| Image | Generate | Makes images from a prompt and waits until they are ready |
| Image | Get | Gets the status or the images of a generation by its ID |
| Style | Get Many | Lists all styles with their image sizes |
| Account | Get Balance | Shows the paid balance and the free images left today |

**Generate** returns one item per image:

```json
{
  "status": "succeeded",
  "creationId": "a93e3d2a-5b1c-4e8f-9d2a-6c7b8e9f0a1b",
  "imageUrl": "https://clipcloud.clipai.pro/images/....webp",
  "imageIndex": 0,
  "imageCount": 1,
  "censored": 0,
  "prompt": "A lighthouse on a cliff at sunset",
  "styleName": "HD-HQ",
  "costCredits": 1.9
}
```

The image itself is in the binary field `data`, ready for the next node: WordPress, Google Drive, Telegram, S3 and so on. Options: negative prompt, number of images (1 to 10), check interval and timeout.

`costCredits` is the cost of the whole generation in ClipCloud credits (1 credit = $0.0025). Free images show `freeImagesUsed` instead.

## Good to know

- Small styles are usually ready in 1 to 5 minutes. Full HD, 4K and upscaled styles can take 15 minutes or more at busy times. The node waits up to 30 minutes by default (up to 60).
- Many input items run at the same time, so 20 prompts take about as long as one.
- For very long jobs you can turn off **Wait for Result**, add a **Wait** node, then use **Get** with the `creationId`.
- Image links are temporary. Keep **Download Images** on, or save the files in the next node.
- Images blocked by the content filter are not charged. If all images are blocked, the node stops with a clear message.
- The node also works as a tool for the n8n AI Agent.

## Example

**Schedule Trigger > ClipCloud (Generate) > WordPress (Upload media)**

ClipCloud: Resource `Image`, Operation `Generate`, Prompt `A cozy cabin in a snowy forest`, Style `HD-HQ`. The next node gets the image in the binary field `data`.

## Resources

- [ClipCloud API docs](https://clipcloud.cliplabs.top/docs/)
- [Styles and prices](https://clipcloud.cliplabs.top/pricing/)
- Support: support@clipcloud.cliplabs.top

Tested with n8n 2.49.

## License

[MIT](LICENSE.md)

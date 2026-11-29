import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError, sleep } from 'n8n-workflow';

type Caller = IExecuteFunctions | ILoadOptionsFunctions;

interface Pending {
	i: number;
	id: string;
	extra: IDataObject;
	interval: number;
	nextCheck: number;
	deadline: number;
}

interface ApiReply {
	status: number;
	body: IDataObject;
}

const DEFAULT_BASE = 'https://clipcloud.clipai.pro';
const NETWORK_RETRIES = 5;

/** Fallback list, used when the style list cannot be loaded (for example while credentials are not set yet). */
const STYLES: Array<[string, string]> = [
	['lowquality', 'Draft, fastest and cheapest (512x512)'],
	['standard', 'Fast, simple scenes (1024x1024)'],
	['standard-512', 'Fast, small (512x512)'],
	['smallHQ', 'High quality, small (512x512)'],
	['HD-HQ', 'High quality, square (1024x1024)'],
	['FullHD-HQ-h', 'Best quality, horizontal (1536x1024)'],
	['FullHD-HQ-v', 'Best quality, vertical (1024x1536)'],
	['standard-2', 'Standard+, wide (1280x832)'],
	['standard-2-FullHD', 'Standard+, wide Full HD (1536x1024)'],
	['photorealistic-1', 'Realistic photo (1280x1024)'],
	['photo-horizontal', 'Large wide photo (2560x1408)'],
	['photo-portrait', 'Portrait photo, vertical (896x1152)'],
	['anime', 'Anime (1024x1024)'],
	['graffiti', 'Graffiti on a wall (1216x832)'],
	['illustration', 'Book illustration (1024x1024)'],
	['oldphoto', 'Vintage photo (1024x1024)'],
	['baroque', 'Baroque painting (1024x1024)'],
	['aquarelle', 'Watercolor (1024x1024)'],
	['pixel-art', 'Pixel art (1024x1024)'],
	['pop-art', 'Pop art (1024x1024)'],
	['pop-art-512', 'Pop art, small (512x512)'],
	['neon-lines', 'Neon line art (1152x896)'],
	['neon-noir', 'Neon noir (1024x1024)'],
	['tilt-shift', 'Miniature effect, best for views from above (1024x1024)'],
	['HQ-4K-h', '4K, horizontal (3840x2048)'],
	['HQ-768-512-h', 'High quality (768x512)'],
	['HQ-832-448-h', 'High quality (832x448)'],
	['HQ-832-640-h', 'High quality (832x640)'],
	['HQ-1024-640-h', 'High quality (1024x640)'],
	['HQ-1200-640-h', 'High quality (1216x640)'],
	['HQ-1280-720-h', 'High quality (1280x768)'],
	['HQ-1920-1024-h', 'High quality, upscaled (1920x1024)'],
	['HQ-512-768-v', 'High quality, vertical (512x768)'],
	['HQ-640-1024-v', 'High quality, vertical (640x1024)'],
	['HQ-1024-1920-v', 'High quality, upscaled, vertical (1024x1920)'],
];

function show(resource: string, operation: string[]) {
	return { show: { resource: [resource], operation } };
}

async function baseUrl(ctx: Caller): Promise<string> {
	const creds = await ctx.getCredentials('clipCloudApi');
	return String(creds.baseUrl || DEFAULT_BASE).replace(/\/+$/, '');
}

/** One API call. Network failures are retried only for GET (a POST may have started a paid generation). */
async function api(
	ctx: Caller,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
): Promise<ApiReply> {
	const options: IHttpRequestOptions = {
		method,
		url: `${await baseUrl(ctx)}${path}`,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout: 60000,
	};
	if (body) options.body = body;
	for (let attempt = 0; ; attempt++) {
		try {
			const res = (await ctx.helpers.httpRequestWithAuthentication.call(
				ctx,
				'clipCloudApi',
				options,
			)) as { statusCode: number; body: unknown };
			const parsed =
				res.body && typeof res.body === 'object'
					? (res.body as IDataObject)
					: { message: String(res.body ?? '') };
			return { status: res.statusCode, body: parsed };
		} catch (error) {
			if (method !== 'GET' || attempt >= NETWORK_RETRIES) {
				throw new NodeApiError(ctx.getNode(), error as JsonObject, {
					message: 'Could not reach ClipCloud',
					description: 'Check the internet connection of your n8n server and try again.',
				});
			}
			await sleep(Math.min(60000, 5000 * 2 ** attempt));
		}
	}
}

/** API text without invisible characters and the "Error!" prefix. */
function clean(text: unknown): string {
	return String(text ?? '')
		.replace(/[\u200B-\u200D\uFEFF]/g, '')
		.replace(/^Error!\s*/i, '')
		.trim();
}

function fail(ctx: IExecuteFunctions, reply: ApiReply, itemIndex: number, hint?: string): never {
	const message = clean(reply.body.message) || `ClipCloud answered with HTTP ${reply.status}`;
	const extra = reply.body.errors ? ` ${JSON.stringify(reply.body.errors)}` : '';
	throw new NodeApiError(ctx.getNode(), reply.body as JsonObject, {
		message: `${message}${extra}`,
		description: hint,
		httpCode: String(reply.status),
		itemIndex,
	});
}

/** Keeps n8n errors as they are and wraps anything else, so the n8n UI shows the details. */
function asNodeError(
	ctx: IExecuteFunctions,
	error: unknown,
	itemIndex: number,
): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	return new NodeApiError(ctx.getNode(), error as JsonObject, { itemIndex });
}

const TOP_UP =
	'Top up the balance in the ClipCloud web panel (https://clipcloud.cliplabs.top/panel/) or in the Telegram bot @clipcloudbot.';

/** ClipCloud answers 400 "Not enough free generations left" when the free images and the paid balance are used up. */
function isNoBalance(reply: ApiReply): boolean {
	return reply.status === 400 && /not enough|balance|free generations/i.test(clean(reply.body.message));
}

function hintFor(status: number): string | undefined {
	if (status === 401)
		return 'Check the API key in the ClipCloud credentials. It starts with "clip-".';
	if (status === 415) return 'The request body must be JSON.';
	if (status === 429) return 'Too many requests. Wait a little and run the workflow again.';
	return undefined;
}

async function getCreation(ctx: IExecuteFunctions, id: string, i: number): Promise<IDataObject> {
	const reply = await api(ctx, 'GET', `/api/creation/${encodeURIComponent(id)}`);
	if (reply.status === 500 || reply.status === 404) {
		throw new NodeApiError(ctx.getNode(), reply.body as JsonObject, {
			message: `Generation not found [ID ${id}]`,
			description:
				'This generation ID is unknown or has expired. Results are kept for a limited time.',
			httpCode: String(reply.status),
			itemIndex: i,
		});
	}
	if (reply.status === 400) {
		fail(ctx, reply, i, 'Check the generation ID. Use the creationId from the Generate operation.');
	}
	if (reply.status !== 200) fail(ctx, reply, i, hintFor(reply.status));
	return reply.body;
}

function isDone(body: IDataObject): boolean {
	return Array.isArray(body.results);
}

function isRunning(body: IDataObject): boolean {
	return body.success === true && body.status === 'in_progress' && !isDone(body);
}

function blocked(ctx: IExecuteFunctions, itemIndex: number): never {
	throw new NodeOperationError(ctx.getNode(), 'All images were blocked by the content filter', {
		itemIndex,
		description: 'Change the prompt and run it again. Blocked images are not charged.',
	});
}

/** Generation ended without images: content filter or a failed job. */
function notMade(ctx: IExecuteFunctions, body: IDataObject, itemIndex: number): never {
	if (Number(body.censored) > 0) blocked(ctx, itemIndex);
	throw new NodeOperationError(ctx.getNode(), clean(body.message) || 'The images were not made', {
		itemIndex,
		description: 'Run it again. Failed images are not charged.',
	});
}

/** Turns a finished generation into one n8n item per image, optionally with the image as binary data. */
async function toItems(
	ctx: IExecuteFunctions,
	body: IDataObject,
	i: number,
	extra: IDataObject,
): Promise<INodeExecutionData[]> {
	const results = (body.results as string[]) || [];
	if (results.length === 0) blocked(ctx, i);
	const download = ctx.getNodeParameter('downloadImages', i, true) as boolean;
	const field = ctx.getNodeParameter('binaryPropertyName', i, 'data') as string;
	const out: INodeExecutionData[] = [];
	for (let n = 0; n < results.length; n++) {
		const json: IDataObject = {
			status: 'succeeded',
			creationId: body.creation_id,
			imageUrl: results[n],
			imageIndex: n,
			imageCount: results.length,
			censored: body.censored ?? 0,
			...extra,
		};
		// for the whole generation: paid credits ($0.0025 each) or free images used
		if (body.cost !== undefined) json.costCredits = body.cost;
		if (body.free_cost !== undefined) json.freeImagesUsed = body.free_cost;
		const item: INodeExecutionData = { json, pairedItem: { item: i } };
		if (download) {
			const file = (await ctx.helpers.httpRequest({
				method: 'GET',
				url: results[n],
				encoding: 'arraybuffer',
				returnFullResponse: true,
				timeout: 120000,
			})) as { body: ArrayBuffer; headers: IDataObject };
			const mime = String(file.headers['content-type'] || 'image/webp').split(';')[0];
			const name = `clipcloud-${String(body.creation_id).slice(0, 8)}-${n + 1}.${mime.split('/')[1] || 'webp'}`;
			item.binary = {
				[field]: await ctx.helpers.prepareBinaryData(Buffer.from(file.body), name, mime),
			};
		}
		out.push(item);
	}
	return out;
}

export class ClipCloud implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ClipCloud',
		name: 'clipCloud',
		icon: { light: 'file:clipcloud.light.svg', dark: 'file:clipcloud.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Generate AI images from text in 35 styles with ClipCloud. 25 free images a day.',
		defaults: { name: 'ClipCloud' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'clipCloudApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Image', value: 'image' },
					{ name: 'Style', value: 'style' },
					{ name: 'Account', value: 'account' },
				],
				default: 'image',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['image'] } },
				options: [
					{
						name: 'Generate',
						value: 'generate',
						description: 'Create images from a text prompt and wait for them',
						action: 'Generate images',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get the status or images of a generation by its ID',
						action: 'Get a generation',
					},
				],
				default: 'generate',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['style'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List many available styles with their image sizes',
						action: 'Get many styles',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get Balance',
						value: 'getBalance',
						description: 'Get the paid balance and the free images left today',
						action: 'Get account balance',
					},
				],
				default: 'getBalance',
			},
			// Image: Generate
			{
				displayName: 'Prompt',
				name: 'prompt',
				type: 'string',
				typeOptions: { rows: 3 },
				required: true,
				default: '',
				placeholder: 'e.g. A red fox in a snowy forest, morning light',
				displayOptions: show('image', ['generate']),
				description:
					'What to draw, up to 2000 characters. Any language works, English gives the best results.',
			},
			{
				displayName: 'Style Name or ID',
				name: 'styleName',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getStyles' },
				required: true,
				default: 'HD-HQ',
				displayOptions: show('image', ['generate']),
				description:
					'The style sets the look, size and price. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Wait for Result',
				name: 'waitForResult',
				type: 'boolean',
				default: true,
				displayOptions: show('image', ['generate']),
				description:
					'Whether to wait until the images are ready. If off, the node returns the generation ID at once and you can use the Get operation later.',
			},
			{
				displayName: 'Download Images',
				name: 'downloadImages',
				type: 'boolean',
				default: true,
				displayOptions: {
					show: { resource: ['image'], operation: ['generate', 'get'] },
					hide: { waitForResult: [false] },
				},
				description:
					'Whether to download the images as binary data. Image links are temporary, so download them to keep or upload the images.',
			},
			{
				displayName: 'Put Output File in Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				displayOptions: {
					show: { resource: ['image'], operation: ['generate', 'get'], downloadImages: [true] },
					hide: { waitForResult: [false] },
				},
				hint: 'The name of the output binary field to put the image in',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: show('image', ['generate']),
				options: [
					{
						displayName: 'Negative Prompt',
						name: 'negativePrompt',
						type: 'string',
						default: '',
						placeholder: 'e.g. text, watermark, blurry',
						description: 'What to avoid in the image, up to 2000 characters',
					},
					{
						displayName: 'Number of Images',
						name: 'count',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 10 },
						default: 1,
						description:
							'How many images to make from one prompt. Each image is a separate output item.',
					},
					{
						displayName: 'Check Interval (Seconds)',
						name: 'pollInterval',
						type: 'number',
						typeOptions: { minValue: 5, maxValue: 120 },
						default: 15,
						description: 'How often to check if the images are ready',
					},
					{
						displayName: 'Timeout (Minutes)',
						name: 'timeout',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 60 },
						default: 30,
						description:
							'Stop waiting after this time. Small styles usually take 1 to 5 minutes, Full HD and 4K can take 15 minutes or more at busy times.',
					},
				],
			},
			// Image: Get
			{
				displayName: 'Generation ID',
				name: 'creationId',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. 12345678-abcd-ef12-3456-7890abcdef12',
				displayOptions: show('image', ['get']),
				description: 'The creationId returned by the Generate operation',
			},
		],
	};

	methods = {
		loadOptions: {
			async getStyles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const notes = new Map(STYLES);
				try {
					const reply = await api(this, 'GET', '/api/styles');
					const styles = reply.body.styles;
					if (reply.status === 200 && Array.isArray(styles) && styles.length) {
						const order = STYLES.map(([name]) => name);
						const rank = (name: string) =>
							order.includes(name) ? order.indexOf(name) : order.length;
						return (styles as IDataObject[])
							.map((s) => {
								const name = String(s.name);
								return {
									name,
									value: name,
									description: notes.get(name) ?? `${s.width}x${s.height}`,
								};
							})
							.sort((x, y) => rank(x.name) - rank(y.name));
					}
				} catch {
					// fall back to the built-in list
				}
				return STYLES.map(([name, description]) => ({ name, value: name, description }));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const output: INodeExecutionData[][] = items.map(() => []);
		const pending: Pending[] = [];

		const failed = (i: number, error: unknown) => {
			if (!this.continueOnFail()) throw asNodeError(this, error, i);
			output[i] = [{ json: { error: (error as Error).message }, pairedItem: { item: i } }];
		};

		// Step 1: run quick operations and start every generation, so they all work at the same time.
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource === 'account' && operation === 'getBalance') {
					const reply = await api(this, 'GET', '/api/users/mybalance');
					if (reply.status !== 200) fail(this, reply, i, hintFor(reply.status));
					const { success, ...rest } = reply.body;
					void success;
					output[i] = [{ json: rest, pairedItem: { item: i } }];
				} else if (resource === 'style' && operation === 'getAll') {
					const reply = await api(this, 'GET', '/api/styles');
					if (reply.status !== 200) fail(this, reply, i, hintFor(reply.status));
					output[i] = ((reply.body.styles as IDataObject[]) || []).map((style) => ({
						json: style,
						pairedItem: { item: i },
					}));
				} else if (resource === 'image' && operation === 'get') {
					const id = (this.getNodeParameter('creationId', i) as string).trim();
					const body = await getCreation(this, id, i);
					if (isDone(body)) {
						output[i] = await toItems(this, body, i, {});
					} else if (isRunning(body)) {
						output[i] = [
							{ json: { status: 'in_progress', creationId: id }, pairedItem: { item: i } },
						];
					} else {
						notMade(this, body, i);
					}
				} else if (resource === 'image' && operation === 'generate') {
					const prompt = (this.getNodeParameter('prompt', i) as string).trim();
					const styleName = this.getNodeParameter('styleName', i) as string;
					const wait = this.getNodeParameter('waitForResult', i, true) as boolean;
					const options = this.getNodeParameter('options', i, {}) as IDataObject;
					if (!prompt) {
						throw new NodeOperationError(this.getNode(), 'Prompt is empty', {
							itemIndex: i,
							description: 'Write what to draw in the Prompt field.',
						});
					}
					const request: IDataObject = { prompt, styleName };
					if (options.negativePrompt) request.negative_prompt = options.negativePrompt;
					if (options.count && Number(options.count) !== 1) request.count = Number(options.count);

					const started = await api(this, 'POST', '/api/creation', request);
					const id = started.body.creation_id;
					if (isNoBalance(started)) {
						throw new NodeApiError(this.getNode(), started.body as JsonObject, {
							message: 'Not enough balance',
							description: `The 25 free images for today are used and the paid balance is empty. ${TOP_UP} Free images come back tomorrow.`,
							httpCode: '400',
							itemIndex: i,
						});
					}
					if (started.status !== 200 || started.body.success !== true || typeof id !== 'string') {
						fail(
							this,
							started,
							i,
							hintFor(started.status) ?? 'Check the prompt, style and your balance.',
						);
					}
					const extra: IDataObject = { prompt, styleName };
					if (wait) {
						const interval = Number(options.pollInterval ?? 15) * 1000;
						pending.push({
							i,
							id,
							extra,
							interval,
							nextCheck: Date.now() + interval,
							deadline: Date.now() + Number(options.timeout ?? 30) * 60000,
						});
					} else {
						output[i] = [
							{
								json: { status: 'in_progress', creationId: id, ...extra },
								pairedItem: { item: i },
							},
						];
					}
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unknown operation "${operation}" for "${resource}"`,
						{ itemIndex: i },
					);
				}
			} catch (error) {
				failed(i, error);
			}
		}

		// Step 2: wait for all started generations together.
		while (pending.length) {
			const next = Math.min(...pending.map((p) => p.nextCheck));
			await sleep(Math.max(0, next - Date.now()));
			for (const p of pending.filter((x) => x.nextCheck <= Date.now())) {
				try {
					const body = await getCreation(this, p.id, p.i);
					if (isRunning(body)) {
						if (Date.now() + p.interval > p.deadline) {
							throw new NodeOperationError(
								this.getNode(),
								`Images were not ready in time [ID ${p.id}]`,
								{
									itemIndex: p.i,
									description:
										'The generation keeps running. Get the images later with the Get operation and this ID, or raise the timeout.',
								},
							);
						}
						p.nextCheck = Date.now() + p.interval;
						continue;
					}
					if (!isDone(body)) notMade(this, body, p.i);
					output[p.i] = await toItems(this, body, p.i, p.extra);
				} catch (error) {
					failed(p.i, error);
				}
				pending.splice(pending.indexOf(p), 1);
			}
		}

		return [output.flat()];
	}
}

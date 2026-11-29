import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class ClipCloudApi implements ICredentialType {
	name = 'clipCloudApi';

	displayName = 'ClipCloud API';

	icon: Icon = {
		light: 'file:../nodes/ClipCloud/clipcloud.light.svg',
		dark: 'file:../nodes/ClipCloud/clipcloud.dark.svg',
	};

	documentationUrl = 'https://clipcloud.cliplabs.top/docs/';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'e.g. clip-xxxxxxxx',
			description:
				'Your ClipCloud API key. It starts with "clip-". Get it free in the web panel at https://clipcloud.cliplabs.top/panel/ or in the Telegram bot @clipcloudbot. Every key gets 25 free images a day. For more, top up the balance in the same panel or bot.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://clipcloud.clipai.pro',
			description:
				'Leave as is. Use https://clipcloud-rumirror.clipai.pro only if the main address is not reachable from your server.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
			url: '/api/users/mybalance',
			method: 'GET',
		},
	};
}

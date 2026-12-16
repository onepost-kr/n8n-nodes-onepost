import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class OnePostApi implements ICredentialType {
	name = 'onePostApi';

	displayName = 'OnePost API';

	icon: Icon = { light: 'file:onepost.svg', dark: 'file:onepost.dark.svg' };

	documentationUrl = 'https://1post.kr/en/developers';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Create an API key at https://1post.kr/mcp/keys. To manage webhooks, enable "Manage webhooks (webhooks:write)" on the key.',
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
			baseURL: 'https://1post.kr/api/v1',
			url: '/me',
			method: 'GET',
		},
	};
}

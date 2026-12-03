import { env } from '$env/dynamic/private';
import Zernio from '@zernio/node';
import { MockChannelProvider } from './mock';
import type { ChannelProvider } from './provider';
import { ZernioAccounts } from './zernio/accounts';
import { ZernioAds } from './zernio/ads';
import { ZernioAttribution } from './zernio/attribution';
import { ZernioCommunity } from './zernio/community';
import { ZernioContent } from './zernio/content';
import { ZernioMessaging } from './zernio/messaging';
export {
	extractZernioSignatureHeader,
	normalizeZernioWebhookPayload,
	verifyZernioHmacSignature,
	ZERNIO_REQUIRED_WEBHOOK_EVENTS
} from './webhook';
export {
	buildZernioSendMessageBody,
	getZernioWebhookSecret,
	isZernioConfigured
} from './zernio/mappers';

/** Facade preserves the provider contract; each adapter owns one external domain. */
export class ZernioChannelProvider implements ChannelProvider {
	private accounts: ZernioAccounts;
	private messaging: ZernioMessaging;
	private content: ZernioContent;
	private ads: ZernioAds;
	private community: ZernioCommunity;
	private attribution: ZernioAttribution;
	constructor(apiKey: string, clientOverride?: Zernio) {
		const client = clientOverride ?? new Zernio({ apiKey, timeout: 20_000 });
		this.accounts = new ZernioAccounts(client);
		this.messaging = new ZernioMessaging(client);
		this.content = new ZernioContent(client);
		this.ads = new ZernioAds(client);
		this.community = new ZernioCommunity(client);
		this.attribution = new ZernioAttribution(client);
	}
	createProfile = (...args: Parameters<ZernioAccounts['createProfile']>) =>
		this.accounts.createProfile(...args);
	getConnectUrl = (...args: Parameters<ZernioAccounts['getConnectUrl']>) =>
		this.accounts.getConnectUrl(...args);
	listPendingFacebookPages = (...args: Parameters<ZernioAccounts['listPendingFacebookPages']>) =>
		this.accounts.listPendingFacebookPages(...args);
	selectPendingFacebookPage = (...args: Parameters<ZernioAccounts['selectPendingFacebookPage']>) =>
		this.accounts.selectPendingFacebookPage(...args);
	listPendingWhatsAppPhones = (...args: Parameters<ZernioAccounts['listPendingWhatsAppPhones']>) =>
		this.accounts.listPendingWhatsAppPhones(...args);
	selectPendingWhatsAppPhone = (
		...args: Parameters<ZernioAccounts['selectPendingWhatsAppPhone']>
	) => this.accounts.selectPendingWhatsAppPhone(...args);
	listAccounts = (...args: Parameters<ZernioAccounts['listAccounts']>) =>
		this.accounts.listAccounts(...args);
	disconnectAccount = (...args: Parameters<ZernioAccounts['disconnectAccount']>) =>
		this.accounts.disconnectAccount(...args);
	sendMessage = (...args: Parameters<ZernioMessaging['sendMessage']>) =>
		this.messaging.sendMessage(...args);
	verifyAndParseWebhook = (...args: Parameters<ZernioMessaging['verifyAndParseWebhook']>) =>
		this.messaging.verifyAndParseWebhook(...args);
	getMediaPresignedUrl = (...args: Parameters<ZernioMessaging['getMediaPresignedUrl']>) =>
		this.messaging.getMediaPresignedUrl(...args);
	listWhatsAppTemplates = (...args: Parameters<ZernioMessaging['listWhatsAppTemplates']>) =>
		this.messaging.listWhatsAppTemplates(...args);
	createWhatsAppTemplate = (...args: Parameters<ZernioMessaging['createWhatsAppTemplate']>) =>
		this.messaging.createWhatsAppTemplate(...args);
	deleteWhatsAppTemplate = (...args: Parameters<ZernioMessaging['deleteWhatsAppTemplate']>) =>
		this.messaging.deleteWhatsAppTemplate(...args);
	createPost = (...args: Parameters<ZernioContent['createPost']>) =>
		this.content.createPost(...args);
	updatePost = (...args: Parameters<ZernioContent['updatePost']>) =>
		this.content.updatePost(...args);
	deletePost = (...args: Parameters<ZernioContent['deletePost']>) =>
		this.content.deletePost(...args);
	listPosts = (...args: Parameters<ZernioContent['listPosts']>) => this.content.listPosts(...args);
	listAdAccounts = (...args: Parameters<ZernioAds['listAdAccounts']>) =>
		this.ads.listAdAccounts(...args);
	boostPost = (...args: Parameters<ZernioAds['boostPost']>) => this.ads.boostPost(...args);
	createStandaloneAd = (...args: Parameters<ZernioAds['createStandaloneAd']>) =>
		this.ads.createStandaloneAd(...args);
	updateAdCampaignStatus = (...args: Parameters<ZernioAds['updateAdCampaignStatus']>) =>
		this.ads.updateAdCampaignStatus(...args);
	listAdCampaigns = (...args: Parameters<ZernioAds['listAdCampaigns']>) =>
		this.ads.listAdCampaigns(...args);
	replyToComment = (...args: Parameters<ZernioCommunity['replyToComment']>) =>
		this.community.replyToComment(...args);
	sendPrivateReplyToComment = (...args: Parameters<ZernioCommunity['sendPrivateReplyToComment']>) =>
		this.community.sendPrivateReplyToComment(...args);
	listCommentAutomations = (...args: Parameters<ZernioCommunity['listCommentAutomations']>) =>
		this.community.listCommentAutomations(...args);
	createCommentAutomation = (...args: Parameters<ZernioCommunity['createCommentAutomation']>) =>
		this.community.createCommentAutomation(...args);
	updateCommentAutomation = (...args: Parameters<ZernioCommunity['updateCommentAutomation']>) =>
		this.community.updateCommentAutomation(...args);
	deleteCommentAutomation = (...args: Parameters<ZernioCommunity['deleteCommentAutomation']>) =>
		this.community.deleteCommentAutomation(...args);
	listComments = (...args: Parameters<ZernioCommunity['listComments']>) =>
		this.community.listComments(...args);
	listReviews = (...args: Parameters<ZernioCommunity['listReviews']>) =>
		this.community.listReviews(...args);
	replyToReview = (...args: Parameters<ZernioCommunity['replyToReview']>) =>
		this.community.replyToReview(...args);
	sendConversionEvents = (...args: Parameters<ZernioAttribution['sendConversionEvents']>) =>
		this.attribution.sendConversionEvents(...args);
	createTrackingSite = (...args: Parameters<ZernioAttribution['createTrackingSite']>) =>
		this.attribution.createTrackingSite(...args);
	getTrackingSite = (...args: Parameters<ZernioAttribution['getTrackingSite']>) =>
		this.attribution.getTrackingSite(...args);
	updateTrackingSite = (...args: Parameters<ZernioAttribution['updateTrackingSite']>) =>
		this.attribution.updateTrackingSite(...args);
	deleteTrackingSite = (...args: Parameters<ZernioAttribution['deleteTrackingSite']>) =>
		this.attribution.deleteTrackingSite(...args);
	getStripeSalesConnectUrl = (...args: Parameters<ZernioAttribution['getStripeSalesConnectUrl']>) =>
		this.attribution.getStripeSalesConnectUrl(...args);
}

export function getChannelProvider(): ChannelProvider {
	const apiKey = env.ZERNIO_API_KEY?.trim();
	if (apiKey) {
		return new ZernioChannelProvider(apiKey);
	}
	return new MockChannelProvider();
}

import test from 'node:test';
import assert from 'node:assert/strict';
import firebaseConfigJson from '../../firebase-applet-config.json';
import {
  YouTubeChatPoller,
  buildRtmpPublishUrl,
  extractChannelId,
  extractVideoId,
  formatGoogleAuthError,
  getFirebaseConfig,
  mapResolutionToYouTube,
  mapYouTubeStreamStatus,
  pickBestBroadcast,
} from './youtube';
import { parseLiveChatCommand } from '../game/redeems';
import { RedeemKind } from '../game/types';

test('getFirebaseConfig matches firebase-applet-config.json', () => {
  const cfg = getFirebaseConfig();
  assert.equal(typeof cfg.projectId, 'string');
  assert.equal(cfg.projectId, firebaseConfigJson.projectId);
  assert.ok(cfg.apiKey.length > 10);
});

test('extractVideoId and extractChannelId handle raw IDs and full YouTube URLs', () => {
  assert.equal(extractVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractChannelId('UC_x5XG1OV2P6uZZ5FSM9Ttw'), 'UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(extractChannelId('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), 'UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(extractChannelId('@SkyObbyLive'), '@SkyObbyLive');
  assert.equal(extractChannelId('https://www.youtube.com/@SkyObbyLive/live'), '@SkyObbyLive');
});

test('buildRtmpPublishUrl and mapResolutionToYouTube format ingestion endpoints cleanly', () => {
  assert.equal(
    buildRtmpPublishUrl('rtmps://a.rtmps.youtube.com/live2/', '/abcd-1234-efgh'),
    'rtmps://a.rtmps.youtube.com/live2/abcd-1234-efgh',
  );
  assert.equal(mapResolutionToYouTube(1920), '1080p');
  assert.equal(mapResolutionToYouTube(1080), '1080p');
  assert.equal(mapResolutionToYouTube(1280), '720p');
});

test('parseLiveChatCommand extracts all supported redeem events', () => {
  assert.equal(parseLiveChatCommand('!tnt'), 'tnt');
  assert.equal(parseLiveChatCommand('!meteor'), 'meteor');
  assert.equal(parseLiveChatCommand('!speed'), 'speedboost');
  assert.equal(parseLiveChatCommand('!hoverboard'), 'hoverboard');
  assert.equal(parseLiveChatCommand('!drone'), 'drone');
  assert.equal(parseLiveChatCommand('!jumpboost'), 'jumpboost');
  assert.equal(parseLiveChatCommand('!shield'), 'shield');
  assert.equal(parseLiveChatCommand('!fly'), 'fly');

  assert.equal(parseLiveChatCommand('LETS GO !DRONE ATTACK'), 'drone');
  assert.equal(parseLiveChatCommand('omg !hoverboard please'), 'hoverboard');
  assert.equal(parseLiveChatCommand('spamming !SPEED BOOST'), 'speedboost');
  assert.equal(parseLiveChatCommand('regular chat message'), null);
});

test('YouTubeChatPoller simulateMessage delivers real usernames and correct RedeemKind', () => {
  const received: Array<{ kind: RedeemKind; username: string }> = [];

  const poller = new YouTubeChatPoller({
    onCommand: (kind, username) => {
      received.push({ kind, username });
    },
  });

  assert.equal(poller.simulateMessage('!drone', 'SajanTheGamer'), true);
  assert.equal(poller.simulateMessage('!hoverboard', 'ParkourMaster99'), true);
  assert.equal(poller.simulateMessage('!tnt', 'ZorinViewer'), true);
  assert.equal(poller.simulateMessage('just chatting', 'Lurker'), false);

  assert.equal(received.length, 3);
  assert.deepEqual(received[0], { kind: 'drone', username: 'SajanTheGamer' });
  assert.deepEqual(received[1], { kind: 'hoverboard', username: 'ParkourMaster99' });
  assert.deepEqual(received[2], { kind: 'tnt', username: 'ZorinViewer' });
});

test('YouTubeChatPoller onMessage emits regular chat messages and commands', () => {
  const seen: Array<{ user: string; msg: string; cmd: RedeemKind | null }> = [];
  const poller = new YouTubeChatPoller({
    onCommand: () => {},
    onMessage: (user, msg, _avatar, cmd) => {
      seen.push({ user, msg, cmd });
    },
  });

  poller.simulateMessage('hello stream!', 'Alice');
  poller.simulateMessage('!fly now', 'Bob');

  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0], { user: 'Alice', msg: 'hello stream!', cmd: null });
  assert.deepEqual(seen[1], { user: 'Bob', msg: '!fly now', cmd: 'fly' });
});

test('formatGoogleAuthError maps access_denied and popup errors clearly', () => {
  const denied = formatGoogleAuthError({ code: 'auth/access-denied', message: 'Error 403: access_denied' });
  assert.equal(denied.code, 'access_denied');
  assert.ok(denied.message.includes(firebaseConfigJson.projectId));

  const blocked = formatGoogleAuthError({ code: 'auth/popup-blocked', message: 'blocked' });
  assert.equal(blocked.code, 'popup_blocked');

  const closed = formatGoogleAuthError({ code: 'auth/popup-closed-by-user', message: 'closed' });
  assert.equal(closed.code, 'popup_closed');

  const devErr = formatGoogleAuthError({ code: 'developer_error', message: 'DEVELOPER_ERROR' });
  assert.equal(devErr.code, 'developer_error');
  assert.ok(devErr.message.includes('com.venchy.ytlivestudio'));
});

test('pickBestBroadcast prioritizes live over ready and ignores complete broadcasts', () => {
  const best = pickBestBroadcast([
    {
      broadcastId: 'old',
      title: 'Old Stream',
      privacyStatus: 'public',
      lifeCycleStatus: 'complete',
      liveChatId: 'chat-old',
      watchUrl: 'https://www.youtube.com/watch?v=old',
      boundStreamId: null,
    },
    {
      broadcastId: 'upcoming',
      title: 'Upcoming',
      privacyStatus: 'unlisted',
      lifeCycleStatus: 'ready',
      liveChatId: 'chat-up',
      watchUrl: 'https://www.youtube.com/watch?v=upcoming',
      boundStreamId: null,
    },
    {
      broadcastId: 'active',
      title: 'Live Now',
      privacyStatus: 'public',
      lifeCycleStatus: 'live',
      liveChatId: 'chat-live',
      watchUrl: 'https://www.youtube.com/watch?v=active',
      boundStreamId: null,
    },
  ]);
  assert.equal(best?.broadcastId, 'active');

  const none = pickBestBroadcast([
    {
      broadcastId: 'old',
      title: 'Old',
      privacyStatus: 'public',
      lifeCycleStatus: 'complete',
      liveChatId: null,
      watchUrl: 'https://www.youtube.com/watch?v=old',
      boundStreamId: null,
    },
  ]);
  assert.equal(none, null);
});

test('formatGoogleAuthError maps UNREGISTERED_ON_API_CONSOLE and mapYouTubeStreamStatus handles states', () => {
  const unreg = formatGoogleAuthError({
    code: '8',
    message: '8: [8] Unknown error [status=UNREGISTERED_ON_API_CONSOLE].',
  });
  assert.equal(unreg.code, 'unregistered_app');
  assert.ok(unreg.message.includes('Browser'));

  assert.equal(mapYouTubeStreamStatus('active'), 'active');
  assert.equal(mapYouTubeStreamStatus('inactive'), 'inactive');
  assert.equal(mapYouTubeStreamStatus('error'), 'inactive');
  assert.equal(mapYouTubeStreamStatus('ready'), 'pending');
  assert.equal(mapYouTubeStreamStatus(undefined), 'pending');
});

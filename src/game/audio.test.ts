import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BGM_URL,
  BGM_VOLUME_BY_PHASE,
  SFX_GAIN_LEVEL,
  SoundEngine,
  midiToHz,
  resolveAssetUrl,
} from './audio';

test('midiToHz converts reference notes accurately', () => {
  assert.ok(Math.abs(midiToHz(69) - 440) < 0.001);
  assert.ok(Math.abs(midiToHz(60) - 261.6255) < 0.01);
  assert.ok(Math.abs(midiToHz(81) - 880) < 0.001);
});

test('looped MP3 BGM is configured quietly below boosted SFX gain', () => {
  assert.equal(BGM_URL, '/assets/aistudio/Mood_Boosting_Music_194a27ca.mp3');
  assert.equal(
    resolveAssetUrl(BGM_URL, 'file:'),
    './assets/aistudio/Mood_Boosting_Music_194a27ca.mp3'
  );
  assert.equal(
    resolveAssetUrl(BGM_URL, 'https:'),
    '/assets/aistudio/Mood_Boosting_Music_194a27ca.mp3'
  );
  assert.ok(BGM_VOLUME_BY_PHASE.playing > 0 && BGM_VOLUME_BY_PHASE.playing <= 0.2);
  assert.ok(BGM_VOLUME_BY_PHASE.title < BGM_VOLUME_BY_PHASE.playing);
  assert.ok(BGM_VOLUME_BY_PHASE.paused < BGM_VOLUME_BY_PHASE.playing);
  assert.ok(SFX_GAIN_LEVEL > 1.2);
});

test('SoundEngine handles ASMR SFX, music mode, mute toggle, and dispose safely without DOM', () => {
  const engine = new SoundEngine();
  assert.equal(engine.isMuted(), false);

  engine.unlock();
  engine.setMusicMode('playing');
  engine.playClick();
  engine.playJumpClick();
  engine.playJump('frontflip');
  engine.playJump('spin360');
  engine.playJump('corkscrew');
  engine.playLand(0.8, 3);
  engine.playBounce();
  engine.playCheckpoint();
  engine.playRespawn();
  engine.playVictory();
  engine.playRedeemPing();
  engine.playTntFuse();
  engine.playTntExplode();
  engine.playMeteorIncoming();
  engine.playMeteorImpact();
  engine.playSpeedBoost();
  engine.playHoverboard();
  engine.playDroneAttack();

  assert.equal(engine.toggleMute(), true);
  assert.equal(engine.isMuted(), true);
  assert.equal(engine.toggleMute(), false);
  assert.equal(engine.isMuted(), false);

  assert.equal(engine.getVolume(), 80);
  engine.setVolume(45);
  assert.equal(engine.getVolume(), 45);
  engine.setVolume(150);
  assert.equal(engine.getVolume(), 100);
  engine.setVolume(-10);
  assert.equal(engine.getVolume(), 0);
  engine.setCustomBgmUrl('/custom/my-track.mp3');
  engine.setCustomBgmUrl(null);

  engine.dispose();
});

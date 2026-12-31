import React from 'react';
import { Bell, BatteryCharging, Check, Info } from 'lucide-react';
import { NativeCapabilities, RecoveryEvent } from '../../games/types';

interface DiagnosticsViewProps {
  capabilities: NativeCapabilities;
  recoveryEvents: RecoveryEvent[];
  onRequestBatteryExemption: () => void;
  onRequestNotifications: () => void;
  onClearLog: () => void;
}

const ANDROID_LIMITATIONS = [
  {
    title: 'WebView throttling on aggressive OEMs',
    detail:
      'When the screen is completely off, Android powers down the physical display. Some manufacturers (MIUI, One UI, ColorOS) throttle WebView animation timers unless battery optimization is disabled for this app.',
  },
  {
    title: 'Silent audio capture requires the PCM bridge',
    detail:
      'Built-in games route Web Audio and music through StreamAudioBridge straight to AAC encoding so speakers stay completely silent. Third-party games without that JS bridge cannot be silenced and captured simultaneously without MediaProjection.',
  },
  {
    title: 'Hardware encoder thermal headroom',
    detail:
      'Sustained 1080×1920 30 fps 3D rendering plus H.264 encoding generates heat. On severe thermal warnings, StreamingForegroundService automatically lowers bitrate to protect stream continuity.',
  },
  {
    title: 'Native RTMP requires the Android APK',
    detail:
      'Browsers cannot open raw RTMP/RTMPS sockets or create Android VirtualDisplay surfaces. Web mode handles YouTube account connection, broadcast creation, and chat monitoring; the Android APK runs full hidden streaming.',
  },
];

export function DiagnosticsView({
  capabilities,
  recoveryEvents,
  onRequestBatteryExemption,
  onRequestNotifications,
  onClearLog,
}: DiagnosticsViewProps) {
  const rows: Array<{ label: string; value: string; ready: boolean }> = [
    {
      label: 'Runtime platform',
      value: capabilities.isNative ? `Android Native (SDK ${capabilities.androidSdk})` : 'Web Browser Preview',
      ready: capabilities.isNative,
    },
    {
      label: 'Off-screen VirtualDisplay',
      value: capabilities.supportsVirtualDisplay ? 'Supported via DisplayManager' : 'Android APK only',
      ready: capabilities.supportsVirtualDisplay,
    },
    {
      label: 'Hardware H.264 / AAC encoder',
      value: capabilities.supportsHardwareEncoder
        ? `${capabilities.videoEncoders.length} video · ${capabilities.audioEncoders.length} audio`
        : 'Android APK only',
      ready: capabilities.supportsHardwareEncoder,
    },
    {
      label: 'Silent local audio bridge',
      value: capabilities.supportsSilentAudioBridge
        ? 'StreamAudioBridge PCM tap ready'
        : 'Web fallback (muted preview)',
      ready: capabilities.supportsSilentAudioBridge,
    },
    {
      label: 'Screen-off foreground service',
      value: capabilities.supportsBackgroundService
        ? 'WakeLock + WifiLock configured'
        : 'Android APK only',
      ready: capabilities.supportsBackgroundService,
    },
    {
      label: 'Battery optimization exemption',
      value: capabilities.isNative
        ? capabilities.batteryOptimizationIgnored
          ? 'Unrestricted'
          : 'Action recommended'
        : 'Not applicable on web',
      ready: capabilities.isNative ? capabilities.batteryOptimizationIgnored : true,
    },
    ...(capabilities.isNative && capabilities.apkSha1
      ? [
          {
            label: 'APK signing SHA-1',
            value: capabilities.apkSha1,
            ready: true,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Diagnostics</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
          Inspect real device capabilities, prepare Android background permissions, review recovery
          events, and understand OS constraints honestly.
        </p>
      </div>

      {/* Capabilities Table */}
      <section className="overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="border-b border-zinc-800 px-5 py-3.5">
          <h2 className="text-sm font-medium text-white">Runtime Capabilities</h2>
        </div>
        <div className="divide-y divide-zinc-800/80">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-1 px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="text-zinc-300">{row.label}</span>
              <span
                className={`font-mono text-xs ${row.ready ? 'text-zinc-200' : 'text-zinc-500'}`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Android Background Permissions */}
      {capabilities.isNative && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111113] p-5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-medium text-white">
                <BatteryCharging className="h-4 w-4 text-zinc-300" />
                <span>Background Battery Access</span>
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Allow Stream Live Games to run unrestricted so Android does not pause the hidden
                game renderer after locking the screen.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequestBatteryExemption}
              disabled={capabilities.batteryOptimizationIgnored}
              className="inline-flex h-9 w-fit cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-default disabled:opacity-60"
            >
              {capabilities.batteryOptimizationIgnored && <Check className="h-3.5 w-3.5" />}
              <span>
                {capabilities.batteryOptimizationIgnored
                  ? 'Already Unrestricted'
                  : 'Request Exemption'}
              </span>
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111113] p-5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-medium text-white">
                <Bell className="h-4 w-4 text-zinc-300" />
                <span>Broadcast Notifications</span>
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Required on Android 13+ to display the live status, stop control, and recovery
                alerts while streaming in the background.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequestNotifications}
              disabled={capabilities.notificationPermissionGranted}
              className="inline-flex h-9 w-fit cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-default disabled:opacity-60"
            >
              {capabilities.notificationPermissionGranted && <Check className="h-3.5 w-3.5" />}
              <span>
                {capabilities.notificationPermissionGranted
                  ? 'Notifications Enabled'
                  : 'Enable Notifications'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* Recovery Event Log */}
      <section className="overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3.5">
          <h2 className="text-sm font-medium text-white">Recovery &amp; Session Events</h2>
          {recoveryEvents.length > 0 && (
            <button
              type="button"
              onClick={onClearLog}
              className="cursor-pointer text-xs text-zinc-400 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        {recoveryEvents.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-zinc-500">
            No recovery events recorded in this session.
          </p>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {recoveryEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col gap-1 px-5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-mono-num shrink-0 text-zinc-500">{ev.timestamp}</span>
                  <span className="shrink-0 font-mono text-zinc-400 capitalize">{ev.source}</span>
                  <span
                    className={`truncate ${
                      ev.severity === 'error'
                        ? 'text-red-300'
                        : ev.severity === 'warning'
                          ? 'text-amber-300'
                          : 'text-zinc-200'
                    }`}
                  >
                    {ev.message}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Honest Android Limitations */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-sm font-medium text-white">
          <Info className="h-4 w-4 text-zinc-400" />
          <span>Known Android Limitations</span>
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {ANDROID_LIMITATIONS.map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-zinc-800 bg-[#111113] p-5"
            >
              <h3 className="text-sm font-medium text-zinc-100">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

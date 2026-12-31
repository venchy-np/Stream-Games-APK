import React from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { GameManifest } from '../../games/types';

interface GameLibraryViewProps {
  games: GameManifest[];
  selectedGameId: string;
  activeStreamingGameId: string | null;
  onSelectGame: (id: string) => void;
  onStartWithGame: (id: string) => void;
  onOpenGameStudio: (id: string) => void;
}

export function GameLibraryView({
  games,
  selectedGameId,
  activeStreamingGameId,
  onSelectGame,
  onStartWithGame,
  onOpenGameStudio,
}: GameLibraryViewProps) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Game Library</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
          Select a game to broadcast in native 9:16 portrait. Each game shares the same hidden
          rendering, silent audio capture, and YouTube streaming engine.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {games.map((game) => {
          const isSelected = game.id === selectedGameId;
          const isLive = game.id === activeStreamingGameId;

          return (
            <article
              key={game.id}
              className={`flex flex-col overflow-hidden rounded-xl border bg-[#111113] transition-colors ${
                isSelected ? 'border-zinc-500' : 'border-zinc-800 hover:border-zinc-700'
              }`}
            >
              <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-zinc-800 bg-zinc-950">
                {game.coverImage ? (
                  <img
                    src={game.coverImage}
                    alt={`${game.name} cover artwork`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-zinc-950 text-zinc-600">
                    <span className="font-mono text-xs">{game.id}</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                <div className="absolute right-4 bottom-3 left-4 flex items-center justify-between gap-2 text-xs font-medium text-zinc-200">
                  <span>
                    {game.category}
                    <span aria-hidden="true" className="mx-1.5 text-zinc-500">
                      ·
                    </span>
                    {game.profile.aspectRatio} Vertical
                  </span>
                  {isLive ? (
                    <span className="font-mono text-[11px] font-semibold text-red-400">LIVE</span>
                  ) : isSelected ? (
                    <span className="text-[11px] text-zinc-200">Selected</span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-1 flex-col p-5">
                <div>
                  <h2 className="text-lg font-semibold text-white">{game.name}</h2>
                  <div className="font-mono-num mt-1 text-xs text-zinc-400">
                    {game.profile.width}×{game.profile.height}
                    <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                      ·
                    </span>
                    {game.profile.fps} fps
                    <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                      ·
                    </span>
                    {game.commands.length}{' '}
                    {game.commands.length === 1 ? 'command' : 'commands'}
                    <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                      ·
                    </span>
                    No watermark
                  </div>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                  {game.shortDescription}
                </p>

                {game.commands.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-zinc-500">
                    {game.commands.map((c) => (
                      <span key={c.command}>{c.command}</span>
                    ))}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectGame(game.id);
                      onStartWithGame(game.id);
                    }}
                    className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#fafafa] px-4 text-xs font-semibold text-[#09090b] whitespace-nowrap transition-opacity hover:opacity-90"
                  >
                    <span>Select for Stream</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>

                  {game.isBuiltIn ? (
                    <button
                      type="button"
                      onClick={() => onOpenGameStudio(game.id)}
                      className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 px-4 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors hover:border-zinc-700 hover:bg-zinc-900"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Open Game &amp; Controls</span>
                    </button>
                  ) : (
                    <a
                      href={game.entryUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-800 px-4 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors hover:border-zinc-700 hover:bg-zinc-900"
                    >
                      <span>Test Entry URL</span>
                    </a>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

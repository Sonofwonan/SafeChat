import React, { useMemo, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Mic, Play, Video, X } from 'lucide-react';
import type { ChatMessage } from '../../shared/types';

type GalleryTab = 'photos' | 'videos' | 'files' | 'audio';

interface MediaGalleryModalProps {
  messages: ChatMessage[];
  onClose: () => void;
  onJumpToMessage?: (messageId: string) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function MediaGalleryModal({
  messages,
  onClose,
  onJumpToMessage,
}: MediaGalleryModalProps) {
  const [tab, setTab] = useState<GalleryTab>('photos');

  const items = useMemo(() => {
    const active = messages.filter((m) => !m.deleted);
    return {
      photos: active.filter((m) => m.kind === 'image' && Boolean(m.imageData)).reverse(),
      videos: active.filter((m) => m.kind === 'video' && Boolean(m.videoData)).reverse(),
      files: active.filter((m) => m.kind === 'file' && Boolean(m.fileData)).reverse(),
      audio: active.filter((m) => m.kind === 'audio' && Boolean(m.audioData)).reverse(),
    };
  }, [messages]);

  const tabs: Array<{ id: GalleryTab; label: string; count: number; icon: React.ReactNode }> = [
    { id: 'photos', label: 'Photos', count: items.photos.length, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'videos', label: 'Videos', count: items.videos.length, icon: <Video className="h-3.5 w-3.5" /> },
    { id: 'files', label: 'Files', count: items.files.length, icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'Voice', count: items.audio.length, icon: <Mic className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Shared media &amp; files</h3>
            <p className="text-[11px] text-slate-500">Everything shared in this chat</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close gallery"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-4 border-b border-slate-200 bg-slate-50 px-2 pt-2">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center justify-center gap-1 border-b-2 px-1 py-2 text-[11px] font-semibold transition ${
                  active
                    ? 'border-[var(--sc-accent)] text-[var(--sc-accent)]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.icon}
                <span className="truncate">{t.label}</span>
                <span className="text-[10px] opacity-75">({t.count})</span>
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === 'photos' && (
            items.photos.length === 0 ? (
              <EmptyState label="No photos shared yet." />
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {items.photos.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (onJumpToMessage) onJumpToMessage(m.id);
                      onClose();
                    }}
                    className="group relative aspect-square overflow-hidden rounded-lg bg-slate-100"
                    title={`From ${m.senderName}`}
                  >
                    <img
                      src={m.imageData}
                      alt={m.text || 'Shared photo'}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  </button>
                ))}
              </div>
            )
          )}

          {tab === 'videos' && (
            items.videos.length === 0 ? (
              <EmptyState label="No videos shared yet." />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {items.videos.map((m) => (
                  <div key={m.id} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <video
                      src={m.videoData}
                      controls
                      playsInline
                      className="aspect-video w-full bg-black object-contain"
                    />
                    <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-slate-600">
                      <span className="truncate font-medium">{m.senderName}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        <Play className="h-3 w-3" />
                        {formatDuration(m.videoDuration)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'files' && (
            items.files.length === 0 ? (
              <EmptyState label="No documents shared yet." />
            ) : (
              <div className="space-y-2">
                {items.files.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-[var(--sc-accent)]">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {m.fileName || 'Document'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {m.senderName}
                        {m.fileSize ? ` • ${formatBytes(m.fileSize)}` : ''}
                      </p>
                    </div>
                    <a
                      href={m.fileData}
                      download={m.fileName || 'document'}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100"
                      aria-label={`Download ${m.fileName || 'document'}`}
                    >
                      <Download className="h-4 w-4" />
                    </a>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'audio' && (
            items.audio.length === 0 ? (
              <EmptyState label="No voice notes shared yet." />
            ) : (
              <div className="space-y-2">
                {items.audio.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-600">
                      <span className="truncate font-semibold text-slate-800">{m.senderName}</span>
                      <span>{formatDuration(m.audioDuration)}</span>
                    </div>
                    <audio src={m.audioData} controls className="h-8 w-full" />
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
      {label}
    </div>
  );
}

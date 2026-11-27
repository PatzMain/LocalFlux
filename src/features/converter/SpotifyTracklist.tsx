import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  CheckSquare,
  Clock,
  Download,
  ListFilter,
  Pause,
  Play,
  Search,
  Square,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { MediaArtwork } from "../../components/ui/MediaArtwork";
import { SpotifyIcon } from "../../components/ui/BrandIcons";
import { MediaInfo, TrackItem } from "../../types";
import { formatDuration } from "../../utils/formatters";
import { Pagination, pageSlice } from "../../components/ui/Pagination";

export interface SpotifyTracklistProps {
  mediaInfo: MediaInfo;
  onEnqueueSelected: (selectedTracks: TrackItem[]) => void;
  onDownloadSingle: (track: TrackItem) => void;
  isEnqueuing?: boolean;
}

export const SpotifyTracklist: React.FC<SpotifyTracklistProps> = ({
  mediaInfo,
  onEnqueueSelected,
  onDownloadSingle,
  isEnqueuing = false,
}) => {
  const initialTracks = useMemo(
    () => mediaInfo.tracks || [],
    [mediaInfo.tracks]
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(initialTracks.map((t) => t.id))
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setPage(0);
  }, [searchQuery, mediaInfo]);

  useEffect(() => {
    setSelectedIds(new Set(initialTracks.map((t) => t.id)));
  }, [initialTracks]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
    };
  }, []);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return initialTracks;
    return initialTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.artist || "").toLowerCase().includes(q)
    );
  }, [initialTracks, searchQuery]);

  const allSelected =
    filteredTracks.length > 0 &&
    filteredTracks.every((t) => selectedIds.has(t.id));

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (allSelected) {
      filteredTracks.forEach((t) => next.delete(t.id));
    } else {
      filteredTracks.forEach((t) => next.add(t.id));
    }
    setSelectedIds(next);
  };

  const toggleTrack = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const handlePreviewToggle = (track: TrackItem) => {
    if (!track.preview_url) return;

    if (activePreviewId === track.id) {
      audioRef.current?.pause();
      setActivePreviewId(null);
    } else {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(track.preview_url);
      audio.volume = 0.7;
      audio.onended = () => setActivePreviewId(null);
      audio.onerror = () => setActivePreviewId(null);
      audio.play().catch(() => setActivePreviewId(null));
      audioRef.current = audio;
      setActivePreviewId(track.id);
    }
  };

  const selectedTracksList = useMemo(() => {
    return initialTracks.filter((t) => selectedIds.has(t.id));
  }, [initialTracks, selectedIds]);

  const totalDurationSec = useMemo(() => {
    return selectedTracksList.reduce(
      (acc, t) => acc + (t.duration_ms ? Math.round(t.duration_ms / 1000) : 0),
      0
    );
  }, [selectedTracksList]);

  return (
    <div className="w-full space-y-4 animate-fadeIn">
      {/* 1. Collection Header Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex items-start gap-4">
          <MediaArtwork
            src={mediaInfo.thumbnail}
            alt={mediaInfo.title}
            provider="spotify"
            format="mp3"
            eager={true}
            className="size-20 sm:size-24 rounded-2xl shadow-md"
            iconClassName="size-9"
          />

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="success" className="gap-1.5 uppercase font-mono text-[10px] tracking-wider">
                <SpotifyIcon className="size-3" />
                <span>{mediaInfo.collection_type || "Collection"}</span>
              </Badge>
              <Badge variant="neutral" className="font-mono text-[10px]">
                MP3 + Cover Art
              </Badge>
            </div>
            <h2 className="text-base sm:text-xl font-bold text-white tracking-tight line-clamp-2 leading-snug">
              {mediaInfo.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 truncate tabular-nums">
              {mediaInfo.author && (
                <>
                  <span className="text-slate-200 font-medium">{mediaInfo.author}</span>
                  {" · "}
                </>
              )}
              {initialTracks.length} {initialTracks.length === 1 ? "track" : "tracks"}
            </p>
          </div>
        </div>

        {/* Search & Select All Bar */}
        <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tracks by title or artist..."
              className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-surface-inset border border-white/10 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20 transition min-h-[44px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear filter"
                className="absolute right-1 top-1/2 -translate-y-1/2 size-9 flex items-center justify-center text-slate-400 hover:text-white rounded-lg"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={toggleSelectAll}
            className="shrink-0"
          >
            {allSelected ? (
              <CheckSquare className="size-4 text-sky-400" />
            ) : (
              <Square className="size-4 text-slate-400" />
            )}
            <span>{allSelected ? "Deselect All" : "Select All"}</span>
          </Button>
        </div>
      </div>

      {/* 2. Track Rows */}
      <div className="rounded-2xl border border-white/[0.08] bg-surface divide-y divide-white/[0.05] overflow-hidden">
        {filteredTracks.length === 0 ? (
          <div className="py-12 px-4 text-center text-slate-400 space-y-2">
            <ListFilter className="size-7 mx-auto text-slate-500" />
            <p className="text-sm font-medium text-slate-300">
              No tracks matched &ldquo;{searchQuery}&rdquo;
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSearchQuery("")}
            >
              Clear filter
            </Button>
          </div>
        ) : (
          pageSlice(filteredTracks, page).map((track) => {
            const isSelected = selectedIds.has(track.id);
            const isPlaying = activePreviewId === track.id;
            const durationFormatted = track.duration_ms
              ? formatDuration(Math.round(track.duration_ms / 1000))
              : "--:--";

            return (
              <div
                key={track.id}
                className={`group flex items-center gap-2.5 sm:gap-3 px-2.5 sm:px-4 py-2 transition-colors ${
                  isSelected ? "bg-sky-500/[0.05]" : "hover:bg-white/[0.025]"
                }`}
              >
                {/* Checkbox Button (44px touch area) */}
                <button
                  type="button"
                  onClick={() => toggleTrack(track.id)}
                  className="size-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-sky-400 hover:bg-white/[0.04] transition shrink-0"
                  aria-label={isSelected ? `Deselect ${track.title}` : `Select ${track.title}`}
                >
                  {isSelected ? (
                    <CheckSquare className="size-4 text-sky-400" />
                  ) : (
                    <Square className="size-4 text-slate-500" />
                  )}
                </button>

                {/* Track Position */}
                <span className="hidden sm:inline-block w-6 text-right font-mono text-xs text-slate-500 tabular-nums shrink-0">
                  {track.position < 10 ? `0${track.position}` : track.position}
                </span>

                {/* Mini Track Cover Artwork */}
                <MediaArtwork
                  src={track.thumbnail || mediaInfo.thumbnail}
                  alt={track.title}
                  provider="spotify"
                  format="mp3"
                  eager={false}
                  className="size-10 rounded-lg"
                  iconClassName="size-4"
                />

                {/* Track Info */}
                <button
                  type="button"
                  className="flex-1 min-w-0 text-left py-1"
                  onClick={() => toggleTrack(track.id)}
                >
                  <p className="text-sm font-medium text-white truncate group-hover:text-sky-300 transition-colors">
                    {track.title}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    {track.artist || mediaInfo.author || "Unknown Artist"}
                  </p>
                </button>

                {/* 30s Audio Preview */}
                {track.preview_url && (
                  <button
                    type="button"
                    onClick={() => handlePreviewToggle(track)}
                    className={`size-10 flex items-center justify-center rounded-xl border transition shrink-0 ${
                      isPlaying
                        ? "bg-sky-500/15 border-sky-400/40 text-sky-300"
                        : "bg-transparent border-transparent text-slate-400 hover:text-white hover:bg-white/[0.05]"
                    }`}
                    aria-label={isPlaying ? "Pause preview" : "Play 30s preview"}
                    title={isPlaying ? "Pause 30s Preview" : "Play 30s Preview"}
                  >
                    {isPlaying ? (
                      <Pause className="size-4" />
                    ) : (
                      <Play className="size-4" />
                    )}
                  </button>
                )}

                {/* Duration */}
                <span className="font-mono text-xs text-slate-500 hidden sm:inline-block tabular-nums shrink-0">
                  {durationFormatted}
                </span>

                {/* 1-Click Single Track MP3 Download */}
                <button
                  type="button"
                  onClick={() => onDownloadSingle(track)}
                  disabled={isEnqueuing}
                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-surface-elevated hover:bg-sky-500/20 text-slate-200 hover:text-sky-300 border border-white/[0.08] hover:border-sky-400/35 text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 shrink-0 disabled:opacity-45"
                  aria-label={`Download ${track.title} as MP3`}
                  title={`Download "${track.title}" as MP3`}
                >
                  <Download className="size-3.5 text-sky-400" />
                  <span className="hidden md:inline font-mono text-[11px]">MP3</span>
                </button>
              </div>
            );
          })
        )}
      </div>

      <Pagination count={filteredTracks.length} page={page} onChange={setPage} />

      {/* 3. Docked Action Bar (positioned cleanly above mobile bottom navigation) */}
      <div className="sticky bottom-[76px] md:bottom-4 z-20 p-3.5 sm:p-4 rounded-2xl border border-white/12 bg-surface-elevated/95 backdrop-blur-md shadow-2xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">Selected</span>
            <Badge variant="primary" className="font-mono text-xs px-2.5 py-0.5">
              {selectedTracksList.length} / {initialTracks.length}
            </Badge>
          </div>
          {totalDurationSec > 0 && (
            <span className="font-mono text-xs text-slate-400 flex items-center gap-1 tabular-nums">
              <Clock className="size-3.5 text-slate-500" />
              {formatDuration(totalDurationSec)}
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={selectedTracksList.length === 0 || isEnqueuing}
          loading={isEnqueuing}
          onClick={() => onEnqueueSelected(selectedTracksList)}
          className="w-full sm:w-auto sm:min-w-[220px]"
        >
          <Download className="size-4" />
          <span>
            {isEnqueuing
              ? "Enqueuing..."
              : `Download ${selectedTracksList.length} Selected (MP3)`}
          </span>
        </Button>
      </div>
    </div>
  );
};

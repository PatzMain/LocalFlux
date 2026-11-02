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
  useEffect(() => { setPage(0); }, [searchQuery, mediaInfo]);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { audioRef.current?.pause(); }, []);

  // Filter tracks by title or artist
  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return initialTracks;
    return initialTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q)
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
    <div className="w-full space-y-4">
      {/* 1. Collection Banner Card */}
      <div className="rounded-xl border border-white/10 bg-gray-900/60 p-4 sm:p-5 backdrop-blur-md transition-all">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
          {mediaInfo.thumbnail ? (
            <img
              src={mediaInfo.thumbnail}
              alt={mediaInfo.title}
              className="w-20 h-20 sm:w-24 sm:h-24 rounded-lg object-cover border border-white/10 shadow-lg shrink-0"
              loading="lazy"
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-lg bg-gray-800 border border-white/10 flex items-center justify-center text-cyan-400 shrink-0">
              <SpotifyIcon className="w-10 h-10" />
            </div>
          )}

          <div className="flex-1 min-w-0 w-full sm:w-auto space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="cyan" className="uppercase font-mono text-[10px] tracking-wider">
                Spotify {mediaInfo.collection_type || "Collection"}
              </Badge>
              <Badge variant="neutral" className="font-mono text-[10px] text-gray-400">
                MP3 Audio Only
              </Badge>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
              {mediaInfo.title}
            </h2>
            <p className="text-xs sm:text-sm text-gray-400 truncate">
              by <span className="text-gray-200">{mediaInfo.author || "Spotify"}</span> •{" "}
              {initialTracks.length} tracks
            </p>
          </div>
        </div>

        {/* Filter & Selection Control Bar */}
        <div className="mt-4 pt-3 border-t border-white/5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Live Search Filter */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tracks by title or artist..."
              className="w-full min-h-[44px] pl-9 pr-8 py-2 rounded-lg bg-gray-950/70 border border-white/10 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-cyan-500/50 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Select All Toggle Button */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleSelectAll}
              className="text-xs h-9 px-3 flex items-center gap-1.5"
            >
              {allSelected ? (
                <CheckSquare className="w-4 h-4 text-cyan-400" />
              ) : (
                <Square className="w-4 h-4 text-gray-400" />
              )}
              <span>{allSelected ? "Deselect All" : "Select All"}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* 2. Tracklist Items Container */}
      <div className="rounded-xl border border-white/10 bg-gray-950/80 divide-y divide-white/5 max-h-[500px] overflow-y-auto overscroll-contain shadow-inner">
        {filteredTracks.length === 0 ? (
          <div className="py-12 text-center text-gray-400">
            <ListFilter className="w-8 h-8 mx-auto mb-2 text-gray-600" />
            <p className="text-sm">No tracks matched &quot;{searchQuery}&quot;</p>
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
                className={`group flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-white/[0.04] transition-colors ${
                  isSelected ? "bg-cyan-950/10" : ""
                }`}
              >
                {/* Checkbox Selector */}
                <button
                  type="button"
                  onClick={() => toggleTrack(track.id)}
                  className="p-1 text-gray-400 hover:text-cyan-400 transition-colors shrink-0"
                  aria-label={isSelected ? "Deselect track" : "Select track"}
                >
                  {isSelected ? (
                    <CheckSquare className="w-4 h-4 text-cyan-400" />
                  ) : (
                    <Square className="w-4 h-4 text-gray-500" />
                  )}
                </button>

                {/* Track Position */}
                <span className="w-6 text-right font-mono text-xs text-gray-500 shrink-0">
                  {track.position < 10 ? `0${track.position}` : track.position}
                </span>

                {/* Track Details */}
                <div
                  className="flex-1 min-w-0 cursor-pointer"
                  onClick={() => toggleTrack(track.id)}
                >
                  <p className="text-xs sm:text-sm font-medium text-white truncate group-hover:text-cyan-300 transition-colors">
                    {track.title}
                  </p>
                  <p className="text-[11px] text-gray-400 truncate">
                    {track.artist}
                  </p>
                </div>

                {/* Audio Preview (if available from Spotify 30s preview) */}
                {track.preview_url && (
                  <button
                    type="button"
                    onClick={() => handlePreviewToggle(track)}
                    className="p-1.5 rounded-md text-gray-400 hover:text-cyan-400 hover:bg-white/5 transition-colors shrink-0"
                    title={isPlaying ? "Pause 30s Preview" : "Play 30s Preview"}
                  >
                    {isPlaying ? (
                      <Pause className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}

                {/* Duration */}
                <span className="font-mono text-[11px] text-gray-500 hidden sm:inline-block shrink-0">
                  {durationFormatted}
                </span>

                {/* SpotMate Pattern: 1-Click Single Track Download */}
                <button
                  type="button"
                  onClick={() => onDownloadSingle(track)}
                  disabled={isEnqueuing}
                  className="p-1.5 sm:px-2.5 sm:py-1 rounded-md bg-white/5 hover:bg-cyan-500/20 text-gray-300 hover:text-cyan-300 border border-white/5 hover:border-cyan-500/30 text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0"
                  title={`Download "${track.title}" directly as MP3`}
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="hidden md:inline font-mono text-[11px]">MP3</span>
                </button>
              </div>
            );
          })
        )}
      </div>

      <Pagination count={filteredTracks.length} page={page} onChange={setPage} />
      {/* 3. Sticky Bottom Enqueue Action Bar */}
      <div className="playlist-actions sticky bottom-20 md:bottom-4 p-3 sm:p-4 rounded-xl border border-cyan-500/30 bg-gray-950/90 backdrop-blur-md shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap min-w-0 items-center gap-3 w-full sm:w-auto justify-between sm:justify-start">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-gray-400">Selected:</span>
            <Badge variant="cyan" className="font-mono text-xs px-2 py-0.5">
              {selectedTracksList.length} / {initialTracks.length}
            </Badge>
          </div>
          {totalDurationSec > 0 && (
            <span className="font-mono text-xs text-gray-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {formatDuration(totalDurationSec)}
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={selectedTracksList.length === 0 || isEnqueuing}
          onClick={() => onEnqueueSelected(selectedTracksList)}
          className="scroll-mb-24 w-full sm:w-auto min-w-0 sm:min-w-[200px] flex items-center justify-center gap-2 font-bold shadow-lg shadow-cyan-500/20"
        >
          <Download className="w-4 h-4" />
          <span>
            {isEnqueuing
              ? "Enqueuing..."
              : `Enqueue ${selectedTracksList.length} Selected (MP3)`}
          </span>
        </Button>
      </div>
    </div>
  );
};

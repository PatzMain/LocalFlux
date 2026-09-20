import React, { useState } from 'react';
import {
  Sparkles,
  Loader2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Key,
  Eye,
  EyeOff,
  ArrowUpCircle,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useUpdateStore } from '../../updater/useUpdateStore';
import { CURRENT_APP_VERSION } from '../../updater/updateService';

export const SettingsAppUpdateCard: React.FC = () => {
  const {
    hasUpdate,
    updateInfo,
    isChecking,
    githubToken,
    tokenValidationStatus,
    tokenValidationError,
    statusMessage,
    error: updateError,
    check: checkForUpdates,
    openDialog,
    saveAndValidateToken,
    clearToken,
  } = useUpdateStore();

  const [inputToken, setInputToken] = useState(githubToken);
  const [showToken, setShowToken] = useState(false);
  const [isExpanded, setIsExpanded] = useState(Boolean(githubToken));

  const handleSave = async () => {
    await saveAndValidateToken(inputToken);
  };

  const handleClear = () => {
    clearToken();
    setInputToken('');
  };

  const isValidating = tokenValidationStatus === 'validating';
  const isValid = tokenValidationStatus === 'valid';
  const isInvalid = tokenValidationStatus === 'invalid';

  return (
    <div className="rounded-2xl bg-slate-950/70 border border-white/10 p-4 space-y-4 shadow-inner">
      {/* Header & Version */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-8 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
            <Sparkles className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-100 font-mono">v{CURRENT_APP_VERSION}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-white/[0.06] border border-white/10 text-slate-400">
                Release
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">Android arm64-v8a Standalone</p>
          </div>
        </div>

        {hasUpdate && updateInfo && (
          <button
            type="button"
            onClick={openDialog}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-300 text-xs font-semibold hover:bg-sky-500/30 transition-colors cursor-pointer shrink-0"
          >
            <ArrowUpCircle className="size-3.5" />
            <span>v{updateInfo.version} Available</span>
          </button>
        )}
      </div>

      {/* Check for Updates Action */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <button
            type="button"
            disabled={isChecking}
            onClick={() => checkForUpdates(true)}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900/90 hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 text-xs font-semibold text-slate-200 border border-white/10 shadow-sm transition-all min-h-[40px] cursor-pointer"
          >
            {isChecking ? (
              <>
                <Loader2 className="size-3.5 text-sky-400 animate-spin" />
                <span>Checking GitHub Releases...</span>
              </>
            ) : (
              <>
                <RefreshCw className="size-3.5 text-sky-400" />
                <span>Check for Updates</span>
              </>
            )}
          </button>

          {hasUpdate && (
            <button
              type="button"
              onClick={openDialog}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold transition-all shadow-md shadow-sky-500/20 cursor-pointer min-h-[40px]"
            >
              <ArrowUpCircle className="size-3.5" />
              <span>View</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px]">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {updateError && (
          <div className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px] text-left">
            <AlertCircle className="size-3.5 shrink-0 text-rose-400" />
            <span className="break-all">{updateError}</span>
          </div>
        )}
      </div>

      {/* Fine-Grained Repository Token Card */}
      <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="size-3.5 text-slate-400" />
            <span className="text-xs font-semibold text-slate-300">Repository Access Token</span>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-[11px] text-sky-400 hover:text-sky-300 font-medium cursor-pointer p-1"
          >
            {isExpanded ? 'Hide' : githubToken ? 'Configured' : 'Configure'}
          </button>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          Optional token for higher GitHub API rate limits. Scoped to <span className="text-slate-300 font-mono">PatzMain/LocalFlux</span> with <span className="text-slate-300">Contents: Read</span> permissions.
        </p>

        {isExpanded && (
          <div className="p-3 rounded-2xl bg-slate-950/90 border border-white/10 space-y-2.5 shadow-inner">
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={inputToken}
                onChange={(e) => setInputToken(e.target.value)}
                placeholder="github_pat_... or ghp_..."
                className="w-full bg-slate-900 border border-white/10 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400 min-h-[40px]"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1.5"
                aria-label={showToken ? 'Hide token' : 'Show token'}
              >
                {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>

            {/* Validation Feedback */}
            {isValid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px]">
                <ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
                <span>Verified: Token has read access to repository releases.</span>
              </div>
            )}

            {isInvalid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px]">
                <AlertCircle className="size-3.5 shrink-0 text-rose-400" />
                <span>{tokenValidationError || 'Failed to authenticate token.'}</span>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2 pt-1">
              {githubToken && (
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={isValidating}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-rose-400 text-xs font-medium border border-rose-500/20 transition-colors flex items-center gap-1 min-h-[40px] cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                  <span>Clear</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSave}
                disabled={isValidating || inputToken.trim() === githubToken}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-bold shadow-sm transition-all min-h-[40px] cursor-pointer"
              >
                {isValidating ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Verifying Token...</span>
                  </>
                ) : (
                  <span>Validate &amp; Save Token</span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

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
    <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-4">
      {/* Header & Version */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-100">LocalFlux v{CURRENT_APP_VERSION}</span>
              <span className="text-[10px] font-mono px-2 py-0.2 rounded-md bg-slate-800/80 border border-slate-700/60 text-slate-400">
                Release
              </span>
            </div>
            <p className="text-[11px] text-slate-500">Android arm64-v8a Standalone</p>
          </div>
        </div>

        {hasUpdate && updateInfo && (
          <button
            type="button"
            onClick={openDialog}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 text-xs font-semibold hover:bg-blue-500/25 transition-colors cursor-pointer"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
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
            className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 active:scale-[0.99] disabled:opacity-50 text-xs font-semibold text-slate-200 border border-slate-700 shadow-sm transition-all"
          >
            {isChecking ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
                <span>Checking GitHub Releases...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5 text-blue-400" />
                <span>Check for Updates</span>
              </>
            )}
          </button>

          {hasUpdate && (
            <button
              type="button"
              onClick={openDialog}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all shadow-md shadow-blue-950/40"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              <span>View</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px]">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {updateError && (
          <div className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px] text-left">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="break-all">{updateError}</span>
          </div>
        )}
      </div>

      {/* Fine-Grained Repository Token Card */}
      <div className="pt-2 border-t border-slate-800/60 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-xs font-semibold text-slate-300">Repository Access Token</span>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-[11px] text-blue-400 hover:text-blue-300 font-medium cursor-pointer"
          >
            {isExpanded ? 'Hide' : githubToken ? 'Configured' : 'Configure'}
          </button>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          Use a GitHub Fine-Grained Personal Access Token (<code className="text-slate-400 font-mono">github_pat_...</code>) scoped to <span className="text-slate-300 font-mono">PatzMain/LocalFlux</span> with <span className="text-slate-300">Contents: Read</span> permissions.
        </p>

        {isExpanded && (
          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/90 space-y-2.5">
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={inputToken}
                onChange={(e) => setInputToken(e.target.value)}
                placeholder="github_pat_... or ghp_..."
                className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-blue-500/60"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-1"
                aria-label={showToken ? 'Hide token' : 'Show token'}
              >
                {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Validation Feedback */}
            {isValid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                <span>Verified: Token has read access to repository releases.</span>
              </div>
            )}

            {isInvalid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px]">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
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
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-400 text-xs font-medium border border-slate-700/60 transition-colors flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSave}
                disabled={isValidating || inputToken.trim() === githubToken}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all"
              >
                {isValidating ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Verifying Token...</span>
                  </>
                ) : (
                  <span>Validate & Save Token</span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

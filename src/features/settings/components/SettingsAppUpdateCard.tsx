import React, { useState } from "react";
import {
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
} from "lucide-react";
import { useUpdateStore } from "../../updater/useUpdateStore";
import { CURRENT_APP_VERSION } from "../../updater/updateService";
import { Button } from "../../../components/ui/Button";
import { Badge } from "../../../components/ui/Badge";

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
    setInputToken("");
  };

  const isValidating = tokenValidationStatus === "validating";
  const isValid = tokenValidationStatus === "valid";
  const isInvalid = tokenValidationStatus === "invalid";

  return (
    <div className="rounded-xl bg-surface-inset border border-white/[0.06] p-3.5 space-y-3.5">
      {/* Version Summary */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-white font-mono tabular-nums">
              v{CURRENT_APP_VERSION}
            </span>
            <Badge variant="neutral" className="text-[10px] font-mono">
              Release
            </Badge>
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            Standalone arm64-v8a &amp; Desktop
          </p>
        </div>

        {hasUpdate && updateInfo && (
          <button
            type="button"
            onClick={openDialog}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-300 text-xs font-semibold hover:bg-sky-500/25 transition shrink-0 min-h-[36px]"
          >
            <ArrowUpCircle className="size-3.5" />
            <span className="font-mono">v{updateInfo.version}</span>
          </button>
        )}
      </div>

      {/* Check for Updates Actions */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={isChecking}
            onClick={() => checkForUpdates(true)}
            className="flex-1 text-xs"
          >
            {isChecking ? (
              <>
                <Loader2 className="size-3.5 text-sky-400 animate-spin" />
                <span>Checking Releases...</span>
              </>
            ) : (
              <>
                <RefreshCw className="size-3.5 text-sky-400" />
                <span>Check for Updates</span>
              </>
            )}
          </Button>

          {hasUpdate && (
            <Button
              variant="primary"
              size="md"
              onClick={openDialog}
              className="text-xs shrink-0"
            >
              <ArrowUpCircle className="size-3.5" />
              <span>View</span>
            </Button>
          )}
        </div>

        {statusMessage && (
          <div className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {updateError && (
          <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
            <AlertCircle className="size-3.5 shrink-0 text-rose-400 mt-0.5" />
            <span className="break-all">{updateError}</span>
          </div>
        )}
      </div>

      {/* Repository Access Token */}
      <div className="pt-3 border-t border-white/[0.06] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Key className="size-3.5 text-slate-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-300 truncate">
              GitHub Access Token
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-xs text-sky-400 hover:text-sky-300 font-semibold py-1 px-2 rounded-lg hover:bg-white/[0.04] transition shrink-0"
          >
            {isExpanded ? "Hide" : githubToken ? "Configured" : "Configure"}
          </button>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          Optional token for higher GitHub API rate limits on{" "}
          <span className="text-slate-300 font-mono">PatzMain/LocalFlux</span>.
        </p>

        {isExpanded && (
          <div className="p-3 rounded-xl bg-canvas/80 border border-white/[0.08] space-y-2.5">
            <div className="relative">
              <input
                type={showToken ? "text" : "password"}
                value={inputToken}
                onChange={(e) => setInputToken(e.target.value)}
                placeholder="github_pat_... or ghp_..."
                className="w-full bg-surface border border-white/10 rounded-xl pl-3 pr-10 py-2.5 text-base sm:text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400/70 min-h-[44px]"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-1 top-1/2 -translate-y-1/2 size-9 flex items-center justify-center text-slate-400 hover:text-slate-200 rounded-lg"
                aria-label={showToken ? "Hide token" : "Show token"}
              >
                {showToken ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>

            {isValid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs">
                <ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
                <span>Verified read access to repository releases.</span>
              </div>
            )}

            {isInvalid && (
              <div className="flex items-center gap-1.5 p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
                <AlertCircle className="size-3.5 shrink-0 text-rose-400" />
                <span>{tokenValidationError || "Failed to authenticate token."}</span>
              </div>
            )}

            <div className="flex gap-2 pt-0.5">
              {githubToken && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={handleClear}
                  disabled={isValidating}
                  className="min-h-[40px]"
                >
                  <Trash2 className="size-3.5" />
                  <span>Clear</span>
                </Button>
              )}

              <Button
                variant="primary"
                size="sm"
                onClick={handleSave}
                disabled={isValidating || inputToken.trim() === githubToken}
                loading={isValidating}
                className="flex-1 min-h-[40px]"
              >
                <span>{isValidating ? "Verifying..." : "Validate & Save"}</span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

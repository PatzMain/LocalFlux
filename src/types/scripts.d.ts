declare module '*/scripts/bump-version.mjs' {
  export function calculateNextVersion(currentVersion: string, bumpTypeOrVersion?: string): string;
  export function updatePackageJson(pkgPath: string, newVersion: string): { oldVersion: string; newVersion: string };
  export function updatePackageLockJson(lockPath: string, newVersion: string): boolean;
  export function updateCargoToml(cargoPath: string, newVersion: string): boolean;
  export function updateCargoLock(lockPath: string, newVersion: string): boolean;
  export function updateTauriConfig(configPath: string, newVersion: string): boolean;
  export function updateTauriProperties(propPath: string, newVersion: string): boolean;
  export function updateChangelog(changelogPath: string, newVersion: string): boolean;
  export function bumpVersion(rootDir?: string, bumpTypeOrVersion?: string): {
    previousVersion: string;
    newVersion: string;
    files: string[];
  };
}

declare module '*/scripts/publish-release.mjs' {
  export interface AssetChecksum {
    fileName: string;
    fullPath: string;
    hash: string;
    sizeBytes: number;
    sizeMb: string;
  }

  export function getGitCommitSha(cwd?: string): string;
  export function getRemoteRepoInfo(cwd?: string): { owner: string; repo: string };
  export function parseGitHubRemote(remoteUrl: string): { owner: string; repo: string };
  export function getGitHubToken(cwd?: string): string | null;
  export function computeAssetChecksums(
    distDir: string,
    targetVersion?: string | null,
    options?: { appName?: string; single?: boolean }
  ): AssetChecksum[];
  export function extractChangelogSection(changelogPath: string, version: string): string;
  export function formatReleaseBody(version: string, changelogNotes: string, checksums: AssetChecksum[]): string;
  export async function checkCommitPushed(owner: string, repo: string, sha: string, token: string | null): Promise<boolean | null>;
  export async function getOrCreateRelease(
    owner: string,
    repo: string,
    version: string,
    body: string,
    token: string,
    options?: { draft?: boolean; prerelease?: boolean }
  ): Promise<any>;
  export async function uploadAssetWithTelemetry(
    uploadUrlTemplate: string,
    releaseId: number,
    asset: AssetChecksum,
    token: string,
    maxRetries?: number,
    isParallel?: boolean
  ): Promise<any>;
  export async function publishRelease(options?: any): Promise<any>;
}

declare module '*/scripts/setup-binaries.mjs' {
  export function readBinaryChecksum(content: string, fileName: string): string;
  export function downloadFile(url: string, destPath: string, expectedSha256: string): Promise<void>;
}

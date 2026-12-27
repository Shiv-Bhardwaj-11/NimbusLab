import { execSync } from 'node:child_process';
import { Router } from 'express';

let cachedGitCommit: string | null = null;

function resolveCommitSha(): string {
  const envCommit =
    process.env.GIT_COMMIT_SHA ||
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA;
  if (envCommit && envCommit.trim().length > 0) {
    return envCommit.trim();
  }
  if (cachedGitCommit !== null) {
    return cachedGitCommit;
  }
  try {
    const out = execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    })
      .toString('utf-8')
      .trim();
    cachedGitCommit = out.length > 0 ? out : 'unknown';
  } catch {
    cachedGitCommit = 'unknown';
  }
  return cachedGitCommit;
}

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const rollNo = process.env.STUDENT_ROLL_NO?.trim() || '2500320101071';
  res.status(200).json({
    roll_no: rollNo,
    problem: 1,
    commit: resolveCommitSha(),
  });
});

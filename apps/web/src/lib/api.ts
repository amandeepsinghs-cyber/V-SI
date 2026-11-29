import type { ApproveResult, Bootstrap, ChatResponse, Lang, Report, VisionResult } from './contracts';

export interface Health {
  status: string;
  service: string;
  version: string;
  dataSource: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const api = {
  health: () => call<Health>('/api/health'),
  bootstrap: () => call<Bootstrap>('/api/bootstrap'),
  vision: (b: { sceneId?: string; imageBase64?: string; personaId?: string; lang?: Lang }) =>
    post<VisionResult>('/api/vision', b),
  chat: (b: { message: string; lang: Lang; sceneId?: string; personaId?: string }) =>
    post<ChatResponse>('/api/chat', b),
  createReport: (b: { sceneId: string; personaId?: string }) => post<Report>('/api/reports', b),
  listReports: () => call<Report[]>('/api/reports'),
  approve: (id: string) => post<ApproveResult>(`/api/reports/${id}/approve`, { dryRun: true }),
};

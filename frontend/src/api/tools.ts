// src/api/tools.ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateToolRequest,
  Tool,
  UpdateToolConditionRequest,
} from '../entities/toolsModel';
import { ApiError } from './auth';
import { apiFetch } from './http';
import { queryKeys } from './queryKeys';

interface ProblemBody {
  detail?: unknown;
  errors?: Record<string, string[]>;
}

async function readProblem(response: Response): Promise<ProblemBody | null> {
  try {
    return (await response.json()) as ProblemBody;
  } catch {
    return null;
  }
}

async function failFrom(response: Response, fallback: string): Promise<never> {
  if (response.status === 403) {
    throw new ApiError('Нет доступа к инструментам для вашей роли', 403);
  }

  const body = await readProblem(response);

  if (response.status === 400 && body?.errors) {
    const first = Object.values(body.errors).flat()[0];
    throw new ApiError(first ?? 'Некорректные данные', 400, body.errors);
  }

  if (response.status === 413) {
    throw new ApiError('Фото слишком большое. Максимальный размер — 10 МиБ и 40 Мп', 413);
  }

  if (response.status === 415) {
    throw new ApiError('Неподдерживаемый формат файла. Выберите JPEG, PNG или WebP', 415);
  }

  const detail = typeof body?.detail === 'string' ? body.detail : undefined;
  throw new ApiError(detail ?? `${fallback} (${response.status})`, response.status);
}

/** GET /api/tools — Issuer, Owner. */
export async function getTools(): Promise<Tool[]> {
  const response = await apiFetch('/api/tools');
  if (!response.ok) return failFrom(response, 'Не удалось загрузить инструменты');
  return (await response.json()) as Tool[];
}

/** GET /api/tools/{id} — Issuer, Owner. */
export async function getTool(id: string): Promise<Tool> {
  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}`);
  if (!response.ok) return failFrom(response, 'Не удалось загрузить инструмент');
  return (await response.json()) as Tool;
}

/** POST /api/tools — Issuer, Owner. */
export async function createTool(payload: CreateToolRequest): Promise<Tool> {
  const response = await apiFetch('/api/tools', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return failFrom(response, 'Не удалось добавить инструмент');
  return (await response.json()) as Tool;
}

/** PATCH /api/tools/{id} — Issuer, Owner. */
export async function updateToolCondition(
  id: string,
  payload: UpdateToolConditionRequest,
): Promise<void> {
  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return failFrom(response, 'Не удалось обновить инструмент');
}

/** DELETE /api/tools/{id} — Owner only. */
export async function deleteTool(id: string): Promise<void> {
  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!response.ok) return failFrom(response, 'Не удалось списать инструмент');
}

/** GET /api/tools/{id}/photo — returns the processed WebP image. */
export async function getToolPhoto(id: string): Promise<Blob> {
  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}/photo`);
  if (!response.ok) return failFrom(response, 'Не удалось загрузить фото инструмента');
  return response.blob();
}

/** PUT /api/tools/{id}/photo — multipart/form-data with the `photo` field. */
export async function uploadToolPhoto(id: string, photo: File): Promise<void> {
  const body = new FormData();
  body.append('photo', photo);

  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}/photo`, {
    method: 'PUT',
    body,
  });
  if (!response.ok) return failFrom(response, 'Не удалось сохранить фото инструмента');
}

/** DELETE /api/tools/{id}/photo. */
export async function deleteToolPhoto(id: string): Promise<void> {
  const response = await apiFetch(`/api/tools/${encodeURIComponent(id)}/photo`, {
    method: 'DELETE',
  });
  if (!response.ok) return failFrom(response, 'Не удалось удалить фото инструмента');
}

export function useTools() {
  return useQuery({ queryKey: queryKeys.tools, queryFn: getTools });
}

export function useTool(id: string) {
  return useQuery({
    queryKey: [...queryKeys.tools, id],
    queryFn: () => getTool(id),
    enabled: Boolean(id),
  });
}

export function useToolPhoto(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.tools, id, 'photo'],
    queryFn: () => getToolPhoto(id),
    enabled: Boolean(id) && enabled,
    staleTime: Infinity,
  });
}

export function useCreateTool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTool,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.tools }),
  });
}

export function useUpdateToolCondition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateToolConditionRequest }) =>
      updateToolCondition(id, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.tools }),
  });
}

export function useDeleteTool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteTool,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.tools }),
  });
}

export function useUploadToolPhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photo }: { id: string; photo: File }) => uploadToolPhoto(id, photo),
    onSuccess: (_data, variables) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.tools }),
        qc.invalidateQueries({ queryKey: [...queryKeys.tools, variables.id, 'photo'] }),
      ]),
  });
}

export function useDeleteToolPhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteToolPhoto,
    onSuccess: (_data, id) => {
      // A deleted photo must not be refetched (the endpoint would now return 404).
      qc.removeQueries({ queryKey: [...queryKeys.tools, id, 'photo'], exact: true });
      return qc.invalidateQueries({ queryKey: queryKeys.tools });
    },
  });
}

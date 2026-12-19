import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../http', () => ({ apiFetch: vi.fn() }));

import { apiFetch } from '../http';
import { createTool, updateToolCondition } from '../tools';

const mockedApiFetch = vi.mocked(apiFetch);

function response(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
  });
}

describe('tool comments API', () => {
  beforeEach(() => mockedApiFetch.mockReset());

  it('sends a comment when creating a tool', async () => {
    const createdTool = {
      id: 'tool-id',
      name: 'Перфоратор',
      condition: 'Good',
      comment: 'Хранить в сухом месте',
      isActive: true,
      holderId: null,
      holderName: null,
      heldSince: null,
    };
    mockedApiFetch.mockResolvedValue(response(201, createdTool));

    const result = await createTool({
      name: 'Перфоратор',
      comment: 'Хранить в сухом месте',
    });

    expect(mockedApiFetch).toHaveBeenCalledWith('/api/tools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Перфоратор', comment: 'Хранить в сухом месте' }),
    });
    expect(result.comment).toBe('Хранить в сухом месте');
  });

  it('updates only the comment when saving a comment edit', async () => {
    mockedApiFetch.mockResolvedValue(response(200));

    await updateToolCondition('tool/id', { comment: 'Проверить перед выдачей' });

    expect(mockedApiFetch).toHaveBeenCalledWith('/api/tools/tool%2Fid', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment: 'Проверить перед выдачей' }),
    });
  });

  it('sends an empty comment to clear the existing comment', async () => {
    mockedApiFetch.mockResolvedValue(response(200));

    await updateToolCondition('tool-id', { comment: '' });

    expect(mockedApiFetch).toHaveBeenCalledWith('/api/tools/tool-id', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ comment: '' }),
    }));
  });

  it('does not silently treat a failed comment update as successful', async () => {
    mockedApiFetch.mockResolvedValue(response(403));

    await expect(updateToolCondition('tool-id', { comment: 'Изменение' }))
      .rejects.toMatchObject({ status: 403 });
  });
});

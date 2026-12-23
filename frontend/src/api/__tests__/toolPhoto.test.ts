import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../http', () => ({ apiFetch: vi.fn() }));

import { apiFetch } from '../http';
import { deleteToolPhoto, getToolPhoto, uploadToolPhoto } from '../tools';

const mockedApiFetch = vi.mocked(apiFetch);

function response(status: number, body?: BodyInit): Response {
  return new Response(body ?? null, { status });
}

describe('tool photo API', () => {
  beforeEach(() => mockedApiFetch.mockReset());

  it('uploads a photo as multipart/form-data using the photo field', async () => {
    mockedApiFetch.mockResolvedValue(response(204));
    const file = new File(['image bytes'], 'tool.png', { type: 'image/png' });

    await uploadToolPhoto('tool/id', file);

    const [url, init] = mockedApiFetch.mock.calls[0];
    expect(url).toBe('/api/tools/tool%2Fid/photo');
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get('photo')).toBe(file);
    // Do not set Content-Type manually: fetch must add the multipart boundary.
    expect(init?.headers).toBeUndefined();
  });

  it('gets the processed image as a Blob', async () => {
    const image = new Blob(['webp bytes'], { type: 'image/webp' });
    mockedApiFetch.mockResolvedValue(response(200, image));

    const result = await getToolPhoto('tool-id');

    expect(mockedApiFetch).toHaveBeenCalledWith('/api/tools/tool-id/photo');
    expect(result.type).toBe('image/webp');
  });

  it('deletes the photo', async () => {
    mockedApiFetch.mockResolvedValue(response(204));

    await deleteToolPhoto('tool-id');

    expect(mockedApiFetch).toHaveBeenCalledWith('/api/tools/tool-id/photo', {
      method: 'DELETE',
    });
  });

  it('surfaces a 413 response as an upload error', async () => {
    mockedApiFetch.mockResolvedValue(response(413));

    await expect(
      uploadToolPhoto(
        'tool-id',
        new File(['too large'], 'large.png', { type: 'image/png' }),
      ),
    ).rejects.toMatchObject({ status: 413 });
  });

  it('surfaces a 415 response as an unsupported-format error', async () => {
    mockedApiFetch.mockResolvedValue(response(415));

    await expect(
      uploadToolPhoto(
        'tool-id',
        new File(['not an image'], 'file.txt', { type: 'text/plain' }),
      ),
    ).rejects.toMatchObject({ status: 415 });
  });
});

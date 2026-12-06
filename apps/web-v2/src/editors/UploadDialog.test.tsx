import type { Sound } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerProvider } from '../audio/player';
import { I18nProvider } from '../i18n';
import { makeFakeEngine, makeMe, makeSound } from '../test/fixtures';
import { UploadDialog } from './UploadDialog';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

interface Call {
  url: string;
  method: string;
}

/**
 * A small server: the uploaded sounds join `/api/sounds`, a PATCH renames one, and a file
 * whose name starts with "bad" is refused. `hold` keeps the next upload in flight until
 * released.
 */
function stubServer() {
  const calls: Call[] = [];
  let sounds: Sound[] = [];
  let held: { release: () => void } | null = null;
  let holdNext = false;
  let seq = 0;
  const mock = vi.fn(async (...[url, init]: [url: string, init?: RequestInit]) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    if (url === '/api/sounds' && method === 'POST') {
      const file = (init!.body as FormData).get('file') as File;
      if (holdNext) {
        holdNext = false;
        await new Promise<void>((resolve) => (held = { release: resolve }));
      }
      if (file.name.startsWith('bad')) {
        return json(415, { error: { code: 'unsupported_type', message: 'Not a readable audio file' } });
      }
      // A file whose name starts with "tagged" comes back as its tags would make it.
      const tags: Partial<Sound> = file.name.startsWith('tagged')
        ? {
            name: 'Tavern Night',
            artists: 'The Bards',
            album: 'Inns of the Realm',
            year: '1999',
            illustration: { type: 'image', url: '/api/images/cover' },
          }
        : {};
      const sound = makeSound({
        id: `s${++seq}`,
        name: file.name.replace(/\.[^.]+$/, ''),
        access: 'owner',
        ...tags,
      });
      sounds = [...sounds, sound];
      return json(201, sound);
    }
    if (url === '/api/sounds') return json(200, sounds);
    const patch = /^\/api\/sounds\/([^/]+)$/.exec(url);
    if (patch && method === 'PATCH') {
      const body = JSON.parse(String(init!.body)) as Partial<Sound>;
      sounds = sounds.map((s) => (s.id === patch[1] ? { ...s, ...body } : s));
      return json(200, sounds.find((s) => s.id === patch[1]));
    }
    // Scenes, mixes, synonyms, categories: none.
    return json(200, []);
  });
  vi.stubGlobal('fetch', mock);
  return {
    calls,
    hold: () => (holdNext = true),
    release: () => held?.release(),
  };
}

function renderUpload() {
  const fake = makeFakeEngine();
  fake.spies.getWaveformPeaks.mockResolvedValue(new Float32Array(480));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <PlayerProvider sounds={[]} engine={fake.engine}>
          <UploadDialog me={makeMe()} onClose={onClose} />
        </PlayerProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), client, onClose };
}

const audio = (name: string) => new File([new Uint8Array(16)], name, { type: 'audio/mpeg' });

const uploadDialog = () => screen.getByRole('dialog', { name: 'Upload sounds' });

/** The summary row of an upload, found by the name it shows. */
const rowOf = async (name: string) => within((await screen.findByText(name)).closest('li')!);

async function upload(user: ReturnType<typeof userEvent.setup>, ...names: string[]) {
  await user.upload(screen.getByLabelText('Choose audio files'), names.map(audio));
}

describe('UploadDialog', () => {
  it('offers to edit a sound once it is uploaded and listed', async () => {
    stubServer();
    const { user } = renderUpload();
    await upload(user, 'Rain.mp3');
    const row = await rowOf('Rain');
    expect(row.getByText('Uploaded')).toBeInTheDocument();
    expect(await row.findByRole('button', { name: 'Edit Rain' })).toBeInTheDocument();
    expect(screen.getByText('1 of 1 uploaded')).toBeInTheDocument();
  });

  it('previews an uploaded sound with the picture and details its file gave it', async () => {
    stubServer();
    const { user } = renderUpload();
    await upload(user, 'tagged-track01.mp3');
    const row = await rowOf('Tavern Night');
    expect(row.getByText('The Bards · Inns of the Realm · 1999')).toBeInTheDocument();
    const picture = screen.getByText('Tavern Night').closest('li')!.querySelector('img');
    expect(picture).toHaveAttribute('src', '/api/images/cover');
  });

  it('offers no edit for a refused file', async () => {
    stubServer();
    const { user } = renderUpload();
    await upload(user, 'bad.mp3', 'Wind.mp3');
    await (await rowOf('Wind')).findByRole('button', { name: 'Edit Wind' });
    const bad = await rowOf('bad.mp3');
    expect(bad.getByText('This file type is not supported')).toBeInTheDocument();
    expect(bad.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 uploaded')).toBeInTheDocument();
  });

  it('offers no edit while a file waits or uploads', async () => {
    const server = stubServer();
    const { user } = renderUpload();
    server.hold();
    await upload(user, 'First.mp3', 'Second.mp3');
    const first = await rowOf('First.mp3');
    const second = await rowOf('Second.mp3');
    expect(first.getByText('Uploading')).toBeInTheDocument();
    expect(second.getByText('Waiting')).toBeInTheDocument();
    expect(first.queryByRole('button')).not.toBeInTheDocument();
    expect(second.queryByRole('button')).not.toBeInTheDocument();

    await act(async () => server.release());
    expect(await (await rowOf('First')).findByRole('button', { name: 'Edit First' })).toBeInTheDocument();
    expect(await (await rowOf('Second')).findByRole('button', { name: 'Edit Second' })).toBeInTheDocument();
  });

  it('opens the sound editor over the summary, and comes back to it on close', async () => {
    stubServer();
    const { user, onClose } = renderUpload();
    await upload(user, 'Rain.mp3');
    await user.click(await (await rowOf('Rain')).findByRole('button', { name: 'Edit Rain' }));

    const editor = await screen.findByRole('dialog', { name: 'Edit sound' });
    expect(within(editor).getByLabelText('Name')).toHaveValue('Rain');
    // Stacked: the upload dialog is still there under it.
    expect(uploadDialog()).toBeInTheDocument();

    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit sound' })).not.toBeInTheDocument());
    expect(uploadDialog()).toBeInTheDocument();
    expect(screen.getByText('1 of 1 uploaded')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the current name of a sound renamed in its editor', async () => {
    const server = stubServer();
    const { user } = renderUpload();
    await upload(user, 'Rain.mp3');
    await user.click(await (await rowOf('Rain')).findByRole('button', { name: 'Edit Rain' }));
    const editor = await screen.findByRole('dialog', { name: 'Edit sound' });
    const name = within(editor).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Storm at sea');
    await user.click(within(editor).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit sound' })).not.toBeInTheDocument());
    expect(server.calls).toContainEqual({ url: '/api/sounds/s1', method: 'PATCH' });
    const row = await rowOf('Storm at sea');
    expect(row.getByRole('button', { name: 'Edit Storm at sea' })).toBeInTheDocument();
    expect(screen.queryByText('Rain')).not.toBeInTheDocument();
  });

  it('drops the edit of a sound that is no longer listed', async () => {
    stubServer();
    const { user, client } = renderUpload();
    await upload(user, 'Rain.mp3');
    await (await rowOf('Rain')).findByRole('button', { name: 'Edit Rain' });

    // Deleted elsewhere: the list no longer has it.
    act(() => client.setQueryData(['sounds'], []));
    const row = await rowOf('Rain.mp3');
    expect(row.queryByRole('button')).not.toBeInTheDocument();
    expect(row.getByText('Uploaded')).toBeInTheDocument();
  });
});

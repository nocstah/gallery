import { reactivePageMock } from '#lib/gallery/__mocks__/reactive-page.mock.svelte.ts';
import { loadLibraryContext, resetLibraryContext } from '#lib/gallery/libraries/library-context.svelte.ts';
import { CuratorError, chatStream, curator, type ChatEvent } from '#lib/utils/curator.ts';
import { secondWithCurator, serving } from '#test/kioku/factories/library-context-factory.ts';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { init, register, waitLocale } from 'svelte-i18n';
import { goto } from '$app/navigation';
import ChatPage from './+page.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }));

vi.mock('$app/state', async () => {
  const { reactivePageMock } = await import('#lib/gallery/__mocks__/reactive-page.mock.svelte.ts');
  return { page: reactivePageMock };
});

vi.mock('#lib/components/layouts/UserPageLayout.svelte', async () => {
  const { default: stub } = await import('#lib/components/spaces/mock-user-page-layout.test-wrapper.svelte');
  return { default: stub };
});

vi.mock('#lib/utils/curator.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('#lib/utils/curator.ts')>();
  return {
    ...original,
    chatStream: vi.fn(),
    curator: {
      ...original.curator,
      chats: vi.fn(() => Promise.resolve([])),
      chat: vi.fn(),
      forgetChat: vi.fn(() => Promise.resolve()),
      warmAsk: vi.fn(() => Promise.resolve({ warming: true })),
      suggestion: vi.fn(() => Promise.resolve({ id: 7, status: 'pending' })),
      decide: vi.fn(() => Promise.resolve({ applied: [7] })),
    },
  };
});

/** chatStream as Curator would answer: each event in turn, then the stream ends. */
const answering = (...events: ChatEvent[]) =>
  vi.mocked(chatStream).mockImplementationOnce((_chatId, _message, onEvent) => {
    for (const event of events) {
      onEvent(event);
    }
    return Promise.resolve('ended');
  });

const ids = Array.from({ length: 20 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`);

const renderPage = () => render(ChatPage, { data: { meta: { title: 'Chat' } } as never });

/** The conversation itself: the header repeats the first question, and a screen-reader line the last answer. */
const thread = () => within(document.querySelector<HTMLElement>('.chat-turns')!);

beforeAll(async () => {
  register('en-US', () => import('#i18n/en.json'));
  await init({ fallbackLocale: 'en-US', initialLocale: 'en-US' });
  await waitLocale('en-US');
});

beforeEach(() => {
  vi.clearAllMocks();
  reactivePageMock.reset('https://gallery.test/chat');
});

describe('the chat page', () => {
  it('offers example questions that ask right away, and warms the model', async () => {
    answering({ type: 'chat', data: { id: 'c1' } }, { type: 'done', data: { id: 'c1' } });
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole('heading', { name: 'Ask your library' })).toBeInTheDocument();
    expect(curator.warmAsk).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Which trips have the most photos?' }));

    expect(chatStream).toHaveBeenCalledWith(
      null,
      'Which trips have the most photos?',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(goto).toHaveBeenCalledWith('?id=c1', expect.objectContaining({ replace: true }));
  });

  it('shows the steps, the photos they found, a proposal to accept, and the answer', async () => {
    answering(
      { type: 'chat', data: { id: 'c1' } },
      { type: 'step', data: { index: 0, tool: 'search_photos', args: { people: ['Simon'], visual: 'beach' } } },
      { type: 'photos', data: { step: 0, total: 34, ids, ranked: false, search_id: 's1' } },
      { type: 'step_done', data: { index: 0, outcome: { found: 34 } } },
      { type: 'step', data: { index: 1, tool: 'propose_album', args: { name: 'Beach days', search_id: 's1' } } },
      { type: 'proposal', data: { step: 1, id: 7, kind: 'album.create', title: 'Album “Beach days”', photos: 34 } },
      { type: 'step_done', data: { index: 1, outcome: { proposed: true, photos: 34 } } },
      { type: 'text', data: { delta: 'I found 34 photos of Simon at the beach' } },
      { type: 'text', data: { delta: ' and proposed an album.' } },
      { type: 'done', data: { id: 'c1' } },
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('textbox'), 'Make an album of Simon at the beach{Enter}');

    expect(thread().getByText('Make an album of Simon at the beach')).toBeInTheDocument();
    expect(screen.getByText('Searched the photos')).toBeInTheDocument();
    expect(screen.getByText('Simon')).toBeInTheDocument();
    expect(screen.getByText('“beach”')).toBeInTheDocument();
    expect(screen.getByText('34 found')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Photo \d+$/ })).toHaveLength(12);
    expect(screen.getByText('20 of 34 shown')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all 20' }));
    expect(screen.getAllByRole('link', { name: /^Photo \d+$/ })).toHaveLength(20);

    expect(thread().getByText('I found 34 photos of Simon at the beach and proposed an album.')).toBeInTheDocument();
    expect(screen.getByText('Proposed an album')).toBeInTheDocument();
    // the button says what accepting does: an album proposed in the chat is made
    const accept = await screen.findByRole('button', { name: 'Make album' });
    await waitFor(() => expect(accept).toBeEnabled());
    await user.click(accept);
    expect(curator.decide).toHaveBeenCalledWith([7], 'accept');
    expect(await screen.findByText(/Applied/)).toBeInTheDocument();
  });

  it('says why an answer broke off and asks again on Try again', async () => {
    answering(
      { type: 'chat', data: { id: 'c1' } },
      { type: 'error', data: { message: 'the local model did not answer' } },
      { type: 'done', data: { id: 'c1' } },
    );
    answering(
      { type: 'chat', data: { id: 'c1' } },
      { type: 'text', data: { delta: 'Here it is.' } },
      { type: 'done', data: { id: 'c1' } },
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('textbox'), 'When were we in Oslo?{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('The answer stopped: the local model did not answer');

    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));

    expect(chatStream).toHaveBeenCalledTimes(2);
    expect(vi.mocked(chatStream).mock.calls[1][1]).toBe('When were we in Oslo?');
    expect(vi.mocked(chatStream).mock.calls[1][0]).toBe('c1');
    expect(await thread().findByText('Here it is.')).toBeInTheDocument();
  });

  it('opens the conversation the URL names', async () => {
    reactivePageMock.reset('https://gallery.test/chat?id=c9');
    vi.mocked(curator.chat).mockResolvedValue({
      id: 'c9',
      title: 'Norway trips',
      updated_at: '2026-10-11T07:00:00Z',
      turns: [
        { role: 'user', text: 'Show me Norway' },
        {
          role: 'assistant',
          text: 'There are 3 trips to Norway.',
          steps: [{ tool: 'list_events', args: { words: 'Norway' }, outcome: { total: 3, events: 3 } }],
          photos: [],
          proposals: [],
          jobs: [],
        },
      ],
    });
    renderPage();

    expect(await screen.findByText('There are 3 trips to Norway.')).toBeInTheDocument();
    expect(thread().getByText('Show me Norway')).toBeInTheDocument();
    expect(curator.chat).toHaveBeenCalledWith('c9');
    expect(screen.getByText('Looked up events and trips')).toBeInTheDocument();
    expect(screen.getByText('3 events')).toBeInTheDocument();
    expect(screen.getByText('Norway trips')).toBeInTheDocument();
  });

  it('aborts an active stream on unmount and never calls goto after leaving the page', async () => {
    let capturedSignal: AbortSignal | undefined;
    let pushEvent: ((event: ChatEvent) => void) | undefined;
    let resolveStream: ((value: 'ended' | 'aborted') => void) | undefined;
    vi.mocked(chatStream).mockImplementationOnce((_chatId, _message, onEvent, signal) => {
      pushEvent = onEvent;
      capturedSignal = signal;
      return new Promise((resolve) => {
        resolveStream = resolve;
      });
    });

    const user = userEvent.setup();
    const { unmount } = renderPage();
    await user.type(screen.getByRole('textbox'), 'Show me sunsets{Enter}');
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    // late events arriving after unmount must never navigate away on another route
    pushEvent?.({ type: 'chat', data: { id: 'c-late' } });
    resolveStream?.('aborted');
    await Promise.resolve();
    expect(goto).not.toHaveBeenCalled();
  });

  it('aborts an in-flight stream and loads the chosen chat when switching conversations mid-stream', async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveStream: ((value: 'ended' | 'aborted') => void) | undefined;
    vi.mocked(curator.chats).mockResolvedValue([
      { id: 'c-other', title: 'Other chat', updated_at: '2026-10-12T08:00:00Z' },
    ]);
    vi.mocked(curator.chat).mockResolvedValue({
      id: 'c-other',
      title: 'Other chat',
      updated_at: '2026-10-12T08:00:00Z',
      turns: [
        { role: 'user', text: 'Previous question' },
        { role: 'assistant', text: 'Loaded other chat.', steps: [], photos: [], proposals: [], jobs: [] },
      ],
    });
    vi.mocked(chatStream).mockImplementationOnce((_chatId, _message, _onEvent, signal) => {
      capturedSignal = signal;
      return new Promise((resolve) => {
        resolveStream = resolve;
      });
    });
    vi.mocked(goto).mockImplementation((url) => {
      reactivePageMock.reset(new URL(String(url), 'https://gallery.test/chat').href);
      return Promise.resolve();
    });

    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Earlier chats' })).toBeInTheDocument());

    await user.type(screen.getByRole('textbox'), 'Still streaming{Enter}');
    expect(capturedSignal?.aborted).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Earlier chats' }));
    await user.click(await screen.findByText('Other chat'));

    expect(capturedSignal?.aborted).toBe(true);
    expect(await screen.findByText('Loaded other chat.')).toBeInTheDocument();
    expect(curator.chat).toHaveBeenCalledWith('c-other');

    resolveStream?.('aborted');
    await Promise.resolve();
    expect(screen.getByText('Loaded other chat.')).toBeInTheDocument();
  });

  it('handles non-sequential step indices without sparse-array crashes', async () => {
    answering(
      { type: 'chat', data: { id: 'c2' } },
      { type: 'step', data: { index: 3, tool: 'search_photos', args: { visual: 'mountains' } } },
      { type: 'photos', data: { step: 3, total: 2, ids: ids.slice(0, 2), ranked: false } },
      { type: 'step_done', data: { index: 3, outcome: { found: 2 } } },
      { type: 'step', data: { index: 1, tool: 'list_events', args: { words: 'Alps' } } },
      { type: 'step_done', data: { index: 1, outcome: { total: 1, events: 1 } } },
      { type: 'text', data: { delta: 'Done.' } },
      { type: 'done', data: { id: 'c2' } },
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByRole('textbox'), 'Mountains{Enter}');
    expect(screen.getByText('Searched the photos')).toBeInTheDocument();
    expect(screen.getByText('2 found')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Photo \d+$/ })).toHaveLength(2);
    expect(screen.getByText('Looked up events and trips')).toBeInTheDocument();
    expect(thread().getByText('Done.')).toBeInTheDocument();
  });
});

// Local Omarchy layer: the words for Curator not answering name the port it is expected on (utils/curator's
// curatorPort): Main's, or the one a library with a Curator of its own names (gallery/libraries).
describe('the chat page while Curator is not answering', () => {
  const offline = (port: number) =>
    `The chat needs the Curator service on port ${port}. Start it from ~/immich with docker compose up -d curator-api curator-worker.`;

  beforeEach(() => {
    resetLibraryContext();
    reactivePageMock.reset('https://gallery.test/chat?id=c9');
    vi.mocked(curator.chat).mockRejectedValueOnce(new CuratorError('Curator is not answering', 0));
  });

  afterEach(() => {
    resetLibraryContext();
  });

  it("names Main's port, as before libraries", async () => {
    renderPage();

    expect(await screen.findByText(offline(2290))).toBeInTheDocument();
  });

  it('names the port of a library with a Curator of its own', async () => {
    await loadLibraryContext(serving(secondWithCurator(2291)));
    renderPage();

    expect(await screen.findByText(offline(2291))).toBeInTheDocument();
  });
});

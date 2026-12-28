import { undoManager } from '#lib/managers/undo-manager.svelte.ts';
import type { JobRow } from '#lib/utils/curator.ts';
import { assetFactory } from '#test/kioku/factories/asset-factory.ts';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import AdjustPhoto from './AdjustPhoto.svelte';
import { AdjustPreview } from './adjust-gl';

// Local Omarchy layer: the photo viewer's Adjust panel against a stand-in Curator. happy-dom has no WebGL, so the panel
// shows the photo as it is and says the preview needs WebGL 2; everything else works the same: the sliders, filters
// and straighten make the settings, Keep sends them, follows the job and accepts its suggestion, and the undo goes
// through Curator's.

const { curatorMock, sdkMock, toastMock, dialogMock } = vi.hoisted(() => ({
  curatorMock: {
    adjust: vi.fn(),
    jobs: vi.fn(),
    decide: vi.fn(),
    undo: vi.fn(),
    cancelJob: vi.fn(),
  },
  sdkMock: { getAssetInfo: vi.fn(), getStack: vi.fn() },
  toastMock: { primary: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
  dialogMock: vi.fn(),
}));

vi.mock('#lib/utils/curator.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/utils/curator.ts')>()),
  curator: curatorMock,
}));
vi.mock('@immich/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/sdk')>()),
  ...sdkMock,
}));
vi.mock('@immich/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@immich/ui')>()),
  toastManager: toastMock,
  modalManager: { showDialog: dialogMock },
}));

const job = (fields: Partial<JobRow>): JobRow => ({
  id: 7,
  kind: 'live.adjust',
  status: 'queued',
  progress: {},
  result: null,
  error: null,
  created_at: '2026-10-15T10:00:00Z',
  started_at: null,
  finished_at: null,
  ...fields,
});

const original = assetFactory.build({ id: 'a' });
const version = assetFactory.build({ id: 'v', thumbhash: 'drawn' });

const slider = (name: string) => screen.getByRole('slider', { name: new RegExp(name) });

describe('AdjustPhoto', () => {
  beforeEach(() => {
    HTMLImageElement.prototype.decode = vi.fn().mockResolvedValue(undefined);
    curatorMock.adjust.mockResolvedValue({ job: 7 });
    curatorMock.jobs.mockResolvedValue([job({ status: 'done', result: { suggestion_id: 99 } })]);
    curatorMock.decide.mockResolvedValue({ applied: [99], failed: [] });
    curatorMock.undo.mockResolvedValue({ undone: [99], conflicts: [] });
    curatorMock.cancelJob.mockResolvedValue({ cancelled: true });
    sdkMock.getAssetInfo.mockImplementation(({ id }: { id: string }) =>
      Promise.resolve(id === 'v' ? version : { ...original, stack: { id: 's', primaryAssetId: 'v', assetCount: 2 } }),
    );
    sdkMock.getStack.mockResolvedValue({ id: 's', primaryAssetId: 'v', assets: [version, original] });
  });

  afterEach(() => {
    undoManager.entries = [];
  });

  it('offers Keep and Reset only once something is changed', async () => {
    render(AdjustPhoto, { asset: original, onClose: vi.fn() });
    expect(screen.getByRole('button', { name: 'keep' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'reset' })).toBeDisabled();

    await fireEvent.input(slider('adjust_exposure'), { target: { value: '20' } });
    expect(screen.getByText('+20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'keep' })).toBeEnabled();

    await fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(screen.getByRole('button', { name: 'keep' })).toBeDisabled();
  });

  it('says when the browser cannot show the preview', async () => {
    render(AdjustPhoto, { asset: original, onClose: vi.fn() });
    expect(await screen.findByText('adjust_no_preview')).toBeInTheDocument();
  });

  it('keeps: sends the settings, accepts the new version, shows it and records the undo', async () => {
    const onClose = vi.fn();
    const onKept = vi.fn();
    render(AdjustPhoto, { asset: original, onClose, onKept });
    await fireEvent.input(slider('adjust_contrast'), { target: { value: '-35' } });
    await fireEvent.click(screen.getByRole('button', { name: 'adjust_filters' }));
    await fireEvent.click(screen.getByRole('button', { name: 'adjust_filter_noir' }));
    await fireEvent.input(slider('adjust_intensity'), { target: { value: '60' } });
    await fireEvent.click(screen.getByRole('button', { name: 'adjust_straighten' }));
    await fireEvent.input(slider('adjust_straighten'), { target: { value: '2.5' } });
    expect(screen.getByText('+2.5°')).toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'keep' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    const [assetId, settings] = curatorMock.adjust.mock.calls[0];
    expect(assetId).toBe('a');
    expect(settings).toMatchObject({ contrast: -0.35, filter: 'noir', intensity: 0.6, angle: 2.5, exposure: 0 });
    expect(curatorMock.decide).toHaveBeenCalledWith([99], 'accept');
    expect(onKept).toHaveBeenCalledWith(version);
    expect(toastMock.primary).toHaveBeenCalledWith(expect.objectContaining({ description: 'adjust_kept' }), {
      timeout: 8000,
    });

    // the bar's undo takes it back through Curator
    expect(undoManager.entries[0].label).toBe('adjust_kept');
    await undoManager.undo();
    expect(curatorMock.undo).toHaveBeenCalledWith([99]);
  });

  it('stays open with the settings when Curator fails', async () => {
    curatorMock.jobs.mockResolvedValue([job({ status: 'failed', error: 'the photo is too large\nTraceback' })]);
    const onClose = vi.fn();
    render(AdjustPhoto, { asset: original, onClose });
    await fireEvent.input(slider('adjust_warmth'), { target: { value: '40' } });
    await fireEvent.click(screen.getByRole('button', { name: 'keep' }));
    expect(await screen.findByText('adjust_failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'keep' })).toBeEnabled();
    expect(curatorMock.decide).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks before throwing changes away, and leaves at once when there are none', async () => {
    const onClose = vi.fn();
    render(AdjustPhoto, { asset: original, onClose });
    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialogMock).not.toHaveBeenCalled();

    await fireEvent.input(slider('adjust_tint'), { target: { value: '10' } });
    dialogMock.mockResolvedValueOnce(false);
    await fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    await waitFor(() => expect(dialogMock).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);

    dialogMock.mockResolvedValueOnce(true);
    await fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });

  it('keeps the viewer from its own keys while open', async () => {
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    render(AdjustPhoto, { asset: original, onClose: vi.fn() });
    await fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('never accepts or closes when Cancel is clicked mid-follow', async () => {
    let resolveJobs: ((rows: JobRow[]) => void) | undefined;
    curatorMock.jobs.mockImplementationOnce(
      () =>
        new Promise<JobRow[]>((resolve) => {
          resolveJobs = resolve;
        }),
    );
    const onClose = vi.fn();
    render(AdjustPhoto, { asset: original, onClose });
    await fireEvent.input(slider('adjust_exposure'), { target: { value: '25' } });
    await fireEvent.click(screen.getByRole('button', { name: 'keep' }));
    await waitFor(() => expect(curatorMock.jobs).toHaveBeenCalledTimes(1));

    await fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    expect(curatorMock.cancelJob).toHaveBeenCalledWith(7);

    // Late resolution of the cancelled poll must not accept or close
    resolveJobs?.([job({ status: 'done', result: { suggestion_id: 99 } })]);
    await Promise.resolve();
    await Promise.resolve();
    expect(curatorMock.decide).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('prevents re-entering the discard confirmation dialog on double cancel', async () => {
    let resolveDialog: ((confirmed: boolean) => void) | undefined;
    dialogMock.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveDialog = resolve;
        }),
    );
    const onClose = vi.fn();
    render(AdjustPhoto, { asset: original, onClose });
    await fireEvent.input(slider('adjust_tint'), { target: { value: '15' } });

    const cancelButton = screen.getByRole('button', { name: 'cancel' });
    await fireEvent.click(cancelButton);
    await fireEvent.click(cancelButton);
    expect(dialogMock).toHaveBeenCalledTimes(1);

    resolveDialog?.(false);
    await Promise.resolve();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('AdjustPreview WebGL2 lifecycle', () => {
  const makeFakeGl = (overrides: Record<string, unknown> = {}) => {
    const loseContext = vi.fn();
    const gl = {
      MAX_TEXTURE_SIZE: 1,
      VERTEX_SHADER: 2,
      FRAGMENT_SHADER: 3,
      COMPILE_STATUS: 4,
      LINK_STATUS: 5,
      TEXTURE_2D: 6,
      TEXTURE_3D: 7,
      LINEAR_MIPMAP_LINEAR: 8,
      LINEAR: 9,
      TEXTURE_MIN_FILTER: 10,
      TEXTURE_MAG_FILTER: 11,
      TEXTURE_WRAP_S: 12,
      TEXTURE_WRAP_T: 13,
      TEXTURE_WRAP_R: 14,
      CLAMP_TO_EDGE: 15,
      getParameter: vi.fn(() => 4096),
      createShader: vi.fn((type: number) => ({ type })),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      getShaderInfoLog: vi.fn(() => 'compile error'),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({ id: 'program' })),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      getProgramInfoLog: vi.fn(() => 'link error'),
      deleteProgram: vi.fn(),
      getUniformLocation: vi.fn(() => ({})),
      createTexture: vi.fn(() => ({ id: 'tex' })),
      bindTexture: vi.fn(),
      texParameteri: vi.fn(),
      deleteTexture: vi.fn(),
      isContextLost: vi.fn(() => false),
      getExtension: vi.fn(() => ({ loseContext })),
      ...overrides,
    };
    return { gl, loseContext };
  };

  it('deletes shaders immediately after link and removes context-lost listener on destroy', () => {
    const { gl, loseContext } = makeFakeGl();
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as unknown as WebGL2RenderingContext);
    const onContextLost = vi.fn();

    const instance = new AdjustPreview(canvas, { onContextLost });
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);

    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledTimes(1);

    instance.destroy();
    expect(loseContext).toHaveBeenCalledTimes(1);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(onContextLost).toHaveBeenCalledTimes(1);
  });

  it('cleans up partial resources and loses context when init fails', () => {
    let textureCount = 0;
    const { gl, loseContext } = makeFakeGl({
      createTexture: vi.fn(() => {
        textureCount += 1;
        return textureCount === 1 ? { id: 'photo' } : null;
      }),
    });
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as unknown as WebGL2RenderingContext);

    expect(() => new AdjustPreview(canvas)).toThrow('the preview texture could not be created');
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });
});

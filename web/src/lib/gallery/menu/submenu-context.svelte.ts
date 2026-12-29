// Local Omarchy layer: coordinates at most one open submenu inside a TileContextMenu, with hover-intent delays so
// diagonal pointer movement from a trigger row into its floating submenu panel never closes the submenu prematurely.
import { getContext, setContext } from 'svelte';

const SUBMENU_CONTEXT_KEY = Symbol('kioku-submenu');

const OPEN_DELAY_MS = 80;
const CLOSE_DELAY_MS = 160;
const SIBLING_CLOSE_DELAY_MS = 110;

export class SubmenuController {
  activeId = $state<string | null>(null);
  activePanel = $state<HTMLUListElement | undefined>(undefined);
  activeTrigger = $state<HTMLButtonElement | undefined>(undefined);

  #openTimer: ReturnType<typeof setTimeout> | undefined;
  #closeTimer: ReturnType<typeof setTimeout> | undefined;

  open(id: string) {
    this.cancelTimers();
    if (this.activeId !== id) {
      this.activePanel = undefined;
      this.activeTrigger = undefined;
      this.activeId = id;
    }
  }

  register(id: string, panel: HTMLUListElement | undefined, trigger: HTMLButtonElement | undefined) {
    if (this.activeId !== id) {
      return;
    }
    this.activePanel = panel;
    this.activeTrigger = trigger;
  }

  unregister(id: string) {
    if (this.activeId !== id) {
      return;
    }
    this.activePanel = undefined;
    this.activeTrigger = undefined;
  }

  close(id?: string) {
    this.cancelTimers();
    if (id && this.activeId !== id) {
      return;
    }
    this.activeId = null;
    this.activePanel = undefined;
    this.activeTrigger = undefined;
  }

  scheduleOpen(id: string) {
    this.cancelClose();
    if (this.activeId === id) {
      return;
    }
    clearTimeout(this.#openTimer);
    this.#openTimer = setTimeout(() => {
      this.#openTimer = undefined;
      this.open(id);
    }, OPEN_DELAY_MS);
  }

  scheduleClose(delay = CLOSE_DELAY_MS) {
    clearTimeout(this.#openTimer);
    this.#openTimer = undefined;
    if (!this.activeId) {
      return;
    }
    clearTimeout(this.#closeTimer);
    this.#closeTimer = setTimeout(() => {
      this.#closeTimer = undefined;
      this.close();
    }, delay);
  }

  scheduleCloseOnSibling() {
    if (!this.activeId) {
      return;
    }
    this.scheduleClose(SIBLING_CLOSE_DELAY_MS);
  }

  cancelClose() {
    clearTimeout(this.#closeTimer);
    this.#closeTimer = undefined;
  }

  cancelTimers() {
    clearTimeout(this.#openTimer);
    clearTimeout(this.#closeTimer);
    this.#openTimer = undefined;
    this.#closeTimer = undefined;
  }

  destroy() {
    this.cancelTimers();
    this.activeId = null;
    this.activePanel = undefined;
    this.activeTrigger = undefined;
  }
}

export const createSubmenuContext = (): SubmenuController => {
  const controller = new SubmenuController();
  setContext(SUBMENU_CONTEXT_KEY, controller);
  return controller;
};

export const useSubmenuContext = (): SubmenuController | undefined =>
  getContext<SubmenuController | undefined>(SUBMENU_CONTEXT_KEY);

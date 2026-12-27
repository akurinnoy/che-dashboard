/*
 * Copyright (c) 2018-2025 Red Hat, Inc.
 * This program and the accompanying materials are made
 * available under the terms of the Eclipse Public License 2.0
 * which is available at https://www.eclipse.org/legal/epl-2.0/
 *
 * SPDX-License-Identifier: EPL-2.0
 *
 * Contributors:
 *   Red Hat, Inc. - initial API and implementation
 */

export interface XtermBundle {
  Terminal: typeof import('@xterm/xterm').Terminal;
  FitAddon: typeof import('@xterm/addon-fit').FitAddon;
}

/**
 * The only module referencing `@xterm/*` packages. Both packages and the
 * terminal stylesheet are imported dynamically, so webpack moves them into
 * an asynchronous chunk that is fetched only when a terminal is opened.
 */
export async function loadXterm(): Promise<XtermBundle> {
  const [xtermModule, fitAddonModule] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/xterm/css/xterm.css'),
  ]);

  return {
    Terminal: xtermModule.Terminal,
    FitAddon: fitAddonModule.FitAddon,
  };
}

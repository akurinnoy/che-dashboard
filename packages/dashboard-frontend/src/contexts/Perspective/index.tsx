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

import React, { createContext, useState } from 'react';

export type Perspective = 'workspaces' | 'agentSpace';

export const PERSPECTIVE_LABELS: Record<Perspective, string> = {
  workspaces: 'Workspaces',
  agentSpace: 'Agents',
};

export interface PerspectiveContextValue {
  perspective: Perspective;
  setPerspective: (perspective: Perspective) => void;
}

export const PerspectiveContext: React.Context<PerspectiveContextValue> =
  createContext<PerspectiveContextValue>({
    perspective: 'workspaces',
    setPerspective: () => {},
  });

export function PerspectiveProvider(props: {
  children: React.ReactNode;
  /** Test hook only: sessions always start on Workspaces and the mode is never persisted. */
  initialPerspective?: Perspective;
}): React.JSX.Element {
  const [perspective, setPerspective] = useState<Perspective>(
    props.initialPerspective ?? 'workspaces',
  );

  return (
    <PerspectiveContext.Provider value={{ perspective, setPerspective }}>
      {props.children}
    </PerspectiveContext.Provider>
  );
}

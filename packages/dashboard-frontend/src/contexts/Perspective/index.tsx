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

import React, { createContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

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

/** The path prefix shared by every agent space route. */
const AGENT_SPACE_PATH_PREFIX = '/agents';

/**
 * Derives the perspective from a router path: the agent space routes live
 * under `/agents`, everything else belongs to the workspaces perspective.
 */
export function derivePerspectiveFromPath(pathname: string): Perspective {
  return pathname.startsWith(AGENT_SPACE_PATH_PREFIX) ? 'agentSpace' : 'workspaces';
}

/**
 * Keeps the perspective glued to the active route: a fresh session that
 * deep-links into an `/agents` route starts on the Agents perspective, and
 * browser Back/Forward between the route classes restores the matching one.
 * The masthead switcher sets the state and navigates, so its own navigation
 * round-trips through the route listener here harmlessly.
 */
export function PerspectiveProvider(props: { children: React.ReactNode }): React.JSX.Element {
  const location = useLocation();
  const routePerspective = derivePerspectiveFromPath(location.pathname);
  const [perspective, setPerspective] = useState<Perspective>(routePerspective);

  useEffect(() => {
    setPerspective(routePerspective);
  }, [routePerspective]);

  return (
    <PerspectiveContext.Provider value={{ perspective, setPerspective }}>
      {props.children}
    </PerspectiveContext.Provider>
  );
}

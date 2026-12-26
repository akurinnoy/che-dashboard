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

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  PERSPECTIVE_LABELS,
  PerspectiveContext,
  PerspectiveProvider,
} from '@/contexts/Perspective';

/** Renders the context value into the DOM so assertions can read it. */
const PerspectiveProbe = (): React.JSX.Element => (
  <PerspectiveContext.Consumer>
    {(value): React.JSX.Element => (
      <div>
        <span data-testid="perspective">{value.perspective}</span>
        <button onClick={() => value.setPerspective('agentSpace')}>switch</button>
      </div>
    )}
  </PerspectiveContext.Consumer>
);

describe('Perspective context', () => {
  it('defaults to the workspaces perspective', () => {
    render(
      <PerspectiveProvider>
        <PerspectiveProbe />
      </PerspectiveProvider>,
    );

    expect(screen.getByTestId('perspective')).toHaveTextContent('workspaces');
  });

  it('honors the initialPerspective test hook', () => {
    render(
      <PerspectiveProvider initialPerspective="agentSpace">
        <PerspectiveProbe />
      </PerspectiveProvider>,
    );

    expect(screen.getByTestId('perspective')).toHaveTextContent('agentSpace');
  });

  it('re-renders consumers when setPerspective is called', () => {
    render(
      <PerspectiveProvider>
        <PerspectiveProbe />
      </PerspectiveProvider>,
    );

    expect(screen.getByTestId('perspective')).toHaveTextContent('workspaces');

    fireEvent.click(screen.getByText('switch'));

    expect(screen.getByTestId('perspective')).toHaveTextContent('agentSpace');
  });

  it('exposes labels for both perspectives', () => {
    expect(PERSPECTIVE_LABELS['agentSpace']).toBe('Agents');
    expect(PERSPECTIVE_LABELS['workspaces']).toBe('Workspaces');
  });

  it('renders consumers without a provider using the default value', () => {
    expect(() => render(<PerspectiveProbe />)).not.toThrow();

    expect(screen.getByTestId('perspective')).toHaveTextContent('workspaces');
  });
});

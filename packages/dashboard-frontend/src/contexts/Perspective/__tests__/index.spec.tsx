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
import { MemoryRouter, useNavigate } from 'react-router-dom';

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

/** Navigates back in the router history, like the browser Back button. */
const BackButton = (): React.JSX.Element => {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>go back</button>;
};

function renderAtLocation(
  initialEntries: string[],
  children: React.ReactNode = <PerspectiveProbe />,
): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <PerspectiveProvider>{children}</PerspectiveProvider>
    </MemoryRouter>,
  );
}

describe('Perspective context', () => {
  it('defaults to the workspaces perspective on a workspaces route', () => {
    renderAtLocation(['/workspaces']);

    expect(screen.getByTestId('perspective')).toHaveTextContent('workspaces');
  });

  it('starts on the agents perspective for a fresh-session deep link to the create route', () => {
    renderAtLocation(['/agents/create']);

    expect(screen.getByTestId('perspective')).toHaveTextContent('agentSpace');
  });

  it('starts on the agents perspective for a fresh-session deep link to a details route', () => {
    renderAtLocation(['/agents/user-che/agent-sandbox-1']);

    expect(screen.getByTestId('perspective')).toHaveTextContent('agentSpace');
  });

  it('restores the workspaces perspective when navigating back from an agent route', () => {
    renderAtLocation(
      ['/workspaces', '/agents/create'],
      <React.Fragment>
        <PerspectiveProbe />
        <BackButton />
      </React.Fragment>,
    );
    expect(screen.getByTestId('perspective')).toHaveTextContent('agentSpace');

    fireEvent.click(screen.getByText('go back'));

    expect(screen.getByTestId('perspective')).toHaveTextContent('workspaces');
  });

  it('re-renders consumers when setPerspective is called', () => {
    renderAtLocation(['/workspaces']);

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

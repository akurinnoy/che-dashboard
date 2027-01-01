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

import AgentImportFromGit from '@/components/AgentSpace/ImportFromGit';

describe('AgentImportFromGit', () => {
  let onCreate: jest.Mock;
  let onLocationChange: jest.Mock;

  function renderComponent(
    props: { isCreating?: boolean; errorMessage?: string | undefined } = {},
  ): void {
    const { isCreating = false, errorMessage = undefined } = props;
    render(
      <AgentImportFromGit
        isCreating={isCreating}
        errorMessage={errorMessage}
        onCreate={onCreate}
        onLocationChange={onLocationChange}
      />,
    );
  }

  function typeLocation(value: string): void {
    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value },
    });
  }

  beforeEach(() => {
    onCreate = jest.fn();
    onLocationChange = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders the Import from Git panel title as a level-2 heading', () => {
    renderComponent();
    const heading = screen.getByRole('heading', { level: 2, name: 'Import from Git' });
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveClass('pf-m-lg');
  });

  test('the git input takes its accessible name from the visible label and is required', () => {
    renderComponent();

    const input = screen.getByRole('textbox', { name: 'Git repo URL' });
    expect(input).not.toHaveAttribute('aria-label');
    expect(input).toHaveAttribute('aria-required', 'true');
  });

  test('a valid HTTPS URL enables the create button and clicking it calls onCreate', () => {
    renderComponent();
    typeLocation('https://github.com/org/repo');
    const button = screen.getByTestId('agent-create-and-open-button');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onCreate).toHaveBeenCalledWith('https://github.com/org/repo');
  });

  test('an http URL keeps the button disabled and shows the HTTPS-only helper text', () => {
    renderComponent();
    typeLocation('http://github.com/org/repo');
    expect(screen.getByTestId('agent-create-and-open-button')).toBeDisabled();
    expect(
      screen.getByText('Only public HTTPS Git repository URLs are supported.'),
    ).toBeInTheDocument();
  });

  test('an error message renders the danger alert', () => {
    renderComponent({ errorMessage: 'repo problem' });
    const alert = screen.getByTestId('agent-git-repo-error');
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveTextContent('repo problem');
  });

  test('editing the location calls onLocationChange', () => {
    renderComponent();
    typeLocation('https://github.com/org/repo');
    expect(onLocationChange).toHaveBeenCalledWith('https://github.com/org/repo');
  });

  test('isCreating disables the create button even with a valid URL', () => {
    renderComponent({ isCreating: true });
    typeLocation('https://github.com/org/repo');
    expect(screen.getByTestId('agent-create-and-open-button')).toBeDisabled();
  });

  test('a padded URL is trimmed before being passed to onCreate', () => {
    renderComponent();
    typeLocation('  https://github.com/org/repo  ');
    const button = screen.getByTestId('agent-create-and-open-button');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onCreate).toHaveBeenCalledWith('https://github.com/org/repo');
  });

  test('a whitespace-only input keeps the button disabled and shows the neutral helper', () => {
    renderComponent();
    typeLocation('   ');
    expect(screen.getByTestId('agent-create-and-open-button')).toBeDisabled();
    expect(
      screen.getByText("Cloned inside the agent's OpenShell sandbox on launch, in user-devspaces."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Only public HTTPS Git repository URLs are supported.'),
    ).not.toBeInTheDocument();
  });
});

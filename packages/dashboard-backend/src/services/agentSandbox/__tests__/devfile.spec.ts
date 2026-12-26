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

import {
  AGENT_SANDBOX_PROVIDER_ATTRIBUTE,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
} from '@eclipse-che/common';

import {
  buildAgentSandboxDevWorkspace,
  generateAgentSandboxName,
  toProjectName,
} from '@/services/agentSandbox/devfile';

const REPOSITORY_URL = 'https://github.com/acme/Demo-Repo.git';
const PINNED_IMAGE = `quay.io/org/agent@sha256:${'a1b2c3d4'.repeat(8)}`;

describe('buildAgentSandboxDevWorkspace', () => {
  test('builds the expected DevWorkspace', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      name: 'my-sandbox',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL, revision: 'main' },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.apiVersion).toBe('workspace.devfile.io/v1alpha2');
    expect(devWorkspace.kind).toBe('DevWorkspace');
    expect(devWorkspace.metadata?.name).toBe('my-sandbox');
    expect(devWorkspace.metadata?.namespace).toBe('user-dev');
    expect(devWorkspace.spec?.started).toBe(true);

    const attributes: { [key: string]: string } | undefined =
      devWorkspace.spec?.template?.attributes;
    expect(attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]).toBe(AGENT_SANDBOX_WORKLOAD_KIND);
    expect(attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE]).toBe('openai');

    expect(devWorkspace.spec?.template?.components).toStrictEqual([
      { name: 'sandbox', container: { image: PINNED_IMAGE } },
    ]);
    expect(devWorkspace.spec?.template?.projects).toStrictEqual([
      {
        name: 'demo-repo',
        git: { remotes: { origin: REPOSITORY_URL }, checkoutFrom: { revision: 'main' } },
      },
    ]);
  });

  test('generates the name when it is omitted', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.metadata?.name).toMatch(/^agent-sandbox-[a-f0-9]{8}$/);
    expect(devWorkspace.metadata?.namespace).toBe('user-dev');
  });

  test('generates the name when it is blank', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      name: '   ',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.metadata?.name).toMatch(/^agent-sandbox-[a-f0-9]{8}$/);
  });

  test('trims the surrounding whitespace of the requested name', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      name: '  my-sandbox  ',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.metadata?.name).toBe('my-sandbox');
  });

  test('defaults started to true', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.spec?.started).toBe(true);
  });

  test('honors started set to false', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
      started: false,
    });

    expect(devWorkspace.spec?.started).toBe(false);
  });

  test('omits checkoutFrom when no revision is given', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.spec?.template?.projects?.[0]?.git?.checkoutFrom).toBeUndefined();
    expect(devWorkspace.spec?.template?.projects).toStrictEqual([
      { name: 'demo-repo', git: { remotes: { origin: REPOSITORY_URL } } },
    ]);
  });

  test('contains exactly one component', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL, revision: 'main' },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.spec?.template?.components?.length).toBe(1);
  });

  test('omits the projects entry entirely when no project is given', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      name: 'my-sandbox',
      providerName: 'openai',
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.spec?.template?.projects).toBeUndefined();
    expect(devWorkspace.spec?.template).not.toHaveProperty('projects');
    // The rest of the sandbox shape is unchanged.
    expect(devWorkspace.metadata?.name).toBe('my-sandbox');
    const attributes: { [key: string]: string } | undefined =
      devWorkspace.spec?.template?.attributes;
    expect(attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]).toBe(AGENT_SANDBOX_WORKLOAD_KIND);
    expect(attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE]).toBe('openai');
    expect(devWorkspace.spec?.template?.components).toStrictEqual([
      { name: 'sandbox', container: { image: PINNED_IMAGE } },
    ]);
  });

  test('keeps the projects entry when a project is given', () => {
    const devWorkspace = buildAgentSandboxDevWorkspace({
      namespace: 'user-dev',
      providerName: 'openai',
      project: { repositoryUrl: REPOSITORY_URL },
      image: PINNED_IMAGE,
    });

    expect(devWorkspace.spec?.template?.projects).toStrictEqual([
      { name: 'demo-repo', git: { remotes: { origin: REPOSITORY_URL } } },
    ]);
  });
});

describe('generateAgentSandboxName', () => {
  test('returns a DNS-1123 compliant name', () => {
    expect(generateAgentSandboxName()).toMatch(/^agent-sandbox-[a-f0-9]{8}$/);
  });

  test('generates a different name on each call', () => {
    expect(generateAgentSandboxName()).not.toBe(generateAgentSandboxName());
  });
});

describe('toProjectName', () => {
  test.each([
    ['https://github.com/acme/repo', 'repo'],
    ['https://github.com/acme/x.git', 'x'],
    ['https://github.com/acme/repo/', 'repo'],
    ['https://github.com/acme/Demo-Repo.git', 'demo-repo'],
    ['https://github.com/acme/My_Cool.Repo', 'my-cool-repo'],
    ['', 'project'],
  ])('maps %s to %s', (repositoryUrl, expected) => {
    expect(toProjectName(repositoryUrl)).toBe(expected);
  });

  test('caps a 100-character repository segment at 63 characters', () => {
    const projectName = toProjectName(`https://github.com/acme/${'a'.repeat(100)}`);

    expect(projectName.length).toBeLessThanOrEqual(63);
    expect(projectName).toMatch(/^[a-z0-9].*[a-z0-9]$/);
    expect(projectName).toBe('a'.repeat(63));
  });

  test('re-trims dashes exposed by the 63-character cap', () => {
    const projectName = toProjectName(`https://github.com/acme/x${'-'.repeat(70)}y`);

    expect(projectName).toBe('x');
  });
});

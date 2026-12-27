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

import { V1alpha2DevWorkspace } from '@devfile/api';
import {
  AGENT_SANDBOX_PROVIDER_ATTRIBUTE,
  AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  AgentSandboxStatus,
} from '@eclipse-che/common';
import { FastifyInstance } from 'fastify';

import { baseApiPath } from '@/constants/config';
import { CheClusterCustomResource, DevWorkspaceClient } from '@/devworkspaceClient';
import { createError } from '@/devworkspaceClient/services/helpers/createError';
import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import * as getTokenModule from '@/routes/api/helpers/getToken';
import { createFastifyError } from '@/services/helpers';
import { setup, teardown } from '@/utils/appBuilder';

jest.mock('../helpers/getDevWorkspaceClient.ts');
jest.mock('../helpers/getToken.ts');
jest.mock('../helpers/getServiceAccountToken.ts', () => ({
  getServiceAccountToken: () => 'sa-token',
}));

describe('Agent Sandboxes Routes', () => {
  let app: FastifyInstance;
  const namespace = 'user-dev';
  const pinnedImage = `quay.io/org/agent@sha256:${'a1b2c3d4'.repeat(8)}`;
  const repositoryUrl = 'https://github.com/acme/demo.git';

  const cheCustomResource = {
    spec: {
      agentSandbox: {
        enabled: true,
        image: pinnedImage,
      },
    },
  } as unknown as CheClusterCustomResource;

  const fetchCheCustomResource = jest.fn(() => Promise.resolve(cheCustomResource));
  const isAgentSandboxEnabled = jest.fn(() => true);
  const getAgentSandboxImage = jest.fn(() => pinnedImage);

  const create = jest.fn((devWorkspace: V1alpha2DevWorkspace) =>
    Promise.resolve({ headers: {}, devWorkspace }),
  );
  const listInNamespace = jest.fn(() => Promise.resolve({ items: [] as V1alpha2DevWorkspace[] }));
  // Fails loudly when a test forgets to configure the fetch mock: resolving
  // undefined here would surface as a confusing TypeError deep in the status
  // mapper instead of pointing at the missing mock setup.
  const getByName = jest.fn<Promise<V1alpha2DevWorkspace>, [string, string]>(() =>
    Promise.reject(new Error('getByName mock not configured for this test')),
  );

  const patchSandbox = {
    metadata: { name: 'sandbox-1', namespace },
    spec: {
      started: true,
      template: {
        attributes: {
          [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
        },
      },
    },
  } as unknown as V1alpha2DevWorkspace;
  const patch = jest.fn(() => Promise.resolve({ headers: {}, devWorkspace: patchSandbox }));
  const deleteSandbox = jest.fn(() => Promise.resolve(undefined));

  // A DevWorkspace without the agent sandbox workload-kind attribute — what
  // the guard must reject with a typed 404 on every by-name route.
  const regularDevWorkspace = {
    metadata: { name: 'regular', namespace },
    spec: { started: true, template: {} },
  } as unknown as V1alpha2DevWorkspace;

  // The by-name lifecycle requests, used by the guard and name-validation
  // test matrices.
  const lifecycleRequests: { method: 'get' | 'post' | 'delete'; suffix: string; label: string }[] =
    [
      { method: 'get', suffix: '', label: 'get' },
      { method: 'post', suffix: '/start', label: 'start' },
      { method: 'post', suffix: '/stop', label: 'stop' },
      { method: 'delete', suffix: '', label: 'delete' },
    ];

  beforeAll(async () => {
    jest.mocked(getDevWorkspaceClient).mockImplementation((token: string) => {
      if (token === 'sa-token') {
        return {
          serverConfigApi: {
            fetchCheCustomResource,
            isAgentSandboxEnabled,
            getAgentSandboxImage,
          },
          devWorkspaceClusterApi: {
            watchInAllNamespaces: () => Promise.resolve(),
          },
        } as unknown as DevWorkspaceClient;
      }
      return {
        devworkspaceApi: {
          create,
          listInNamespace,
          getByName,
          patch,
          delete: deleteSandbox,
        },
      } as unknown as DevWorkspaceClient;
    });

    app = await setup({
      env: {
        OPENSHIFT_CONSOLE_URL: 'cluster-console-url',
      },
    });
  });

  afterAll(() => {
    teardown(app);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('creates an OpenShell DevWorkspace with the configured digest-pinned image, provider and project', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(200);
    expect(create).toHaveBeenCalledTimes(1);

    const devWorkspace = create.mock.calls[0][0];
    const attributes: { [key: string]: string } | undefined =
      devWorkspace.spec?.template?.attributes;
    expect(attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]).toBe(AGENT_SANDBOX_WORKLOAD_KIND);
    expect(attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE]).toBe('openai');

    const containers = (devWorkspace.spec?.template?.components ?? []).filter(
      component => component.container !== undefined,
    );
    expect(containers).toHaveLength(1);
    expect(containers[0].container?.image).toBe(pinnedImage);

    expect(devWorkspace.spec?.template?.projects?.[0]?.git?.remotes?.origin).toBe(repositoryUrl);
    expect(devWorkspace.spec?.started).toBe(true);
    expect(devWorkspace.metadata?.namespace).toBe(namespace);

    const body = res.json();
    expect(body.devWorkspace).toEqual(devWorkspace);
    expect(body.status).toEqual({ status: AgentSandboxStatus.STARTING });
  });

  test('creates a sandbox without a project when none is given', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'opencode',
      });

    expect(res.statusCode).toEqual(200);
    expect(create).toHaveBeenCalledTimes(1);

    const devWorkspace = create.mock.calls[0][0];
    expect(devWorkspace.spec?.template).not.toHaveProperty('projects');
    expect(devWorkspace.spec?.template?.attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE]).toBe(
      'opencode',
    );

    const body = res.json();
    expect(body.devWorkspace).toEqual(devWorkspace);
    expect(body.status).toEqual({ status: AgentSandboxStatus.STARTING });
  });

  test('uses the requested name when provided', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: 'my-sandbox',
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(200);
    expect(create.mock.calls[0][0].metadata?.name).toBe('my-sandbox');
  });

  test('returns a 400 field error when the configured image is not digest-pinned', async () => {
    getAgentSandboxImage.mockReturnValueOnce('quay.io/org/agent:latest');

    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    const body = res.json();
    expect(body.code).toBe('ImageWithoutDigest');
    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
    // The configured image value must not be echoed back to the client.
    expect(body.message).not.toContain('quay.io/org/agent:latest');
    expect(create).not.toHaveBeenCalled();
  });

  test('returns a 401 before any cluster access when the request carries no bearer token', async () => {
    // The manual mock hides the real behavior; reproduce it for this request.
    jest.spyOn(getTokenModule, 'getToken').mockImplementationOnce(() => {
      throw createFastifyError('FST_UNAUTHORIZED', 'Bearer Token Authorization is required', 401);
    });

    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(401);
    expect(fetchCheCustomResource).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  test('returns a 400 field error when the agent sandbox feature is disabled', async () => {
    isAgentSandboxEnabled.mockReturnValueOnce(false);

    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    expect(res.json().code).toBe('AgentSandboxDisabled');
    expect(create).not.toHaveBeenCalled();
  });

  test.each([[''], ['bad name!']])(
    'returns a 400 field error for an invalid provider name %s',
    async (providerName: string) => {
      const res = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
        .payload({
          providerName,
          project: { repositoryUrl },
        });

      expect(res.statusCode).toEqual(400);
      expect(res.json().code).toBe('InvalidProviderName');
      expect(fetchCheCustomResource).not.toHaveBeenCalled();
    },
  );

  test('does not echo a raw newline in the provider name error message', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai\nEVIL',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    expect(res.json().code).toBe('InvalidProviderName');
    expect(res.json().message).not.toContain('\n');
  });

  test('creates a sandbox with a 63-character provider name', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'a'.repeat(63),
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(200);
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('returns a 400 for a 64-character provider name', async () => {
    // Rejected by the JSON schema (maxLength 63), so the body is Fastify's
    // default validation error rather than a typed field error.
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'a'.repeat(64),
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    // Fastify's default validation error carries its own error code, not a
    // typed agent sandbox field-error code.
    expect(res.json().code).toBe('FST_ERR_VALIDATION');
    expect(create).not.toHaveBeenCalled();
  });

  test.each([
    ['an empty repository URL', { repositoryUrl: '' }],
    ['a non-http repository URL', { repositoryUrl: 'javascript:alert(1)' }],
    ['an http repository URL', { repositoryUrl: 'http://github.com/acme/demo.git' }],
    [
      'a repository URL with a username and password',
      {
        repositoryUrl: 'https://user:pass@github.com/acme/demo.git',
      },
    ],
    [
      'a repository URL with a username only',
      {
        repositoryUrl: 'https://user@github.com/acme/demo.git',
      },
    ],
    ['a repository URL with an empty host', { repositoryUrl: 'https:///acme/demo.git' }],
    ['a revision with a leading hyphen', { repositoryUrl, revision: '-evil' }],
  ])(
    'returns a 400 for %s',
    async (_label: string, project: { repositoryUrl: string; revision?: string }) => {
      const res = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
        .payload({
          providerName: 'openai',
          project,
        });

      expect(res.statusCode).toEqual(400);
      expect(create).not.toHaveBeenCalled();
    },
  );

  test('creates a sandbox with a revision', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        providerName: 'openai',
        project: { repositoryUrl, revision: 'feature/x.1' },
      });

    expect(res.statusCode).toEqual(200);
    expect(create.mock.calls[0][0].spec?.template?.projects?.[0]?.git?.checkoutFrom?.revision).toBe(
      'feature/x.1',
    );
  });

  test('returns a typed 409 when a DevWorkspace already exists under the name', async () => {
    // The devworkspace client rejects with the production createError
    // wrapper, whose `name` is the caller-supplied API label — the guard
    // must therefore match on the preserved `statusCode`, not on a class
    // name.
    create.mockRejectedValueOnce(
      createError(
        Object.assign(new Error('devworkspaces.workspace.devfile.io "my-sandbox" already exists'), {
          code: 409,
          headers: {},
          body: { reason: 'AlreadyExists' },
        }),
        'CUSTOM_OBJECTS_API_ERROR',
        `Unable to create devworkspace ${namespace}/my-sandbox`,
      ),
    );

    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: 'my-sandbox',
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(409);
    const body = res.json();
    expect(body.code).toBe('SandboxAlreadyExists');
    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('returns a 400 field error for an invalid sandbox name', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: 'bad name!',
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    expect(res.json().code).toBe('InvalidSandboxName');
    expect(fetchCheCustomResource).not.toHaveBeenCalled();
  });

  test('does not echo a raw newline in the sandbox name error message', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: 'bad\nname',
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    expect(res.json().code).toBe('InvalidSandboxName');
    expect(res.json().message).not.toContain('\n');
    expect(fetchCheCustomResource).not.toHaveBeenCalled();
  });

  test('returns a 400 for a 64-character sandbox name', async () => {
    // Rejected by the JSON schema (maxLength 63), so the body is Fastify's
    // default validation error rather than a typed field error.
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: 'a'.repeat(64),
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('creates a sandbox with a 63-character name', async () => {
    const name = 'a'.repeat(63);
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name,
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(200);
    expect(create.mock.calls[0][0].metadata?.name).toBe(name);
  });

  test('generates a name when the requested name is blank', async () => {
    const res = await app
      .inject()
      .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
      .payload({
        name: '   ',
        providerName: 'openai',
        project: { repositoryUrl },
      });

    expect(res.statusCode).toEqual(200);
    const created = create.mock.calls[0][0] as V1alpha2DevWorkspace;
    expect(created.metadata?.name).toMatch(/^agent-sandbox-[a-f0-9]{8}$/);
  });

  test('lists only OpenShell sandboxes with mapped statuses', async () => {
    const runningSandbox = {
      metadata: { name: 'sandbox-1', namespace },
      spec: {
        started: true,
        template: {
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
          },
        },
      },
      status: {
        conditions: [{ type: 'Ready', status: 'True' }],
      },
    } as unknown as V1alpha2DevWorkspace;
    const regularWorkspace = {
      metadata: { name: 'regular', namespace },
      spec: {
        started: true,
        template: {},
      },
    } as unknown as V1alpha2DevWorkspace;
    const wrongKindWorkspace = {
      metadata: { name: 'wrong-kind', namespace },
      spec: {
        started: true,
        template: {
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'regular',
          },
        },
      },
    } as unknown as V1alpha2DevWorkspace;
    listInNamespace.mockResolvedValueOnce({
      items: [runningSandbox, regularWorkspace, wrongKindWorkspace],
    });

    const res = await app.inject().get(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`);

    expect(res.statusCode).toEqual(200);
    const body = res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].status.status).toBe(AgentSandboxStatus.RUNNING);
  });

  test('returns a typed 404 when the DevWorkspace carries a different workload kind', async () => {
    const wrongKindWorkspace = {
      metadata: { name: 'wrong-kind', namespace },
      spec: {
        started: true,
        template: {
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'regular',
          },
        },
      },
    } as unknown as V1alpha2DevWorkspace;
    getByName.mockResolvedValueOnce(wrongKindWorkspace);

    const res = await app
      .inject()
      .get(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/wrong-kind`);

    expect(res.statusCode).toEqual(404);
    expect(res.json().code).toBe('SandboxNotFound');
  });

  test('returns the sandbox with its mapped status', async () => {
    const stoppedSandbox = {
      metadata: { name: 'sandbox-1', namespace },
      spec: {
        started: false,
        template: {
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
          },
        },
      },
    } as unknown as V1alpha2DevWorkspace;
    getByName.mockResolvedValueOnce(stoppedSandbox);

    const res = await app
      .inject()
      .get(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1`);

    expect(res.statusCode).toEqual(200);
    const body = res.json();
    expect(body.devWorkspace).toEqual(stoppedSandbox);
    expect(body.status.status).toBe(AgentSandboxStatus.STOPPED);
  });

  test('propagates the error of a missing sandbox instead of returning 200', async () => {
    // The devworkspace client rejects on not-found; the production
    // createError wrapper preserves the Kubernetes status code on the
    // wrapped error, so the rejection is built through it.
    getByName.mockRejectedValueOnce(
      createError(
        Object.assign(new Error('"devworkspaces.workspace.devfile.io" not found'), {
          code: 404,
          headers: {},
          body: { reason: 'NotFound' },
        }),
        'CUSTOM_OBJECTS_API_ERROR',
        `Unable to get devworkspace ${namespace}/missing`,
      ),
    );

    const res = await app
      .inject()
      .get(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/missing`);

    expect(res.statusCode).toEqual(404);
  });

  describe('agent sandbox lifecycle', () => {
    test('create -> list -> start -> stop -> delete round trip', async () => {
      // create
      const createRes = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`)
        .payload({
          providerName: 'openai',
          project: { repositoryUrl },
        });
      expect(createRes.statusCode).toEqual(200);
      const created = create.mock.calls[0][0];
      const sandboxName = created.metadata?.name;
      expect(sandboxName).toBeDefined();

      // list
      listInNamespace.mockResolvedValueOnce({ items: [created] });
      const listRes = await app
        .inject()
        .get(`${baseApiPath}/namespace/${namespace}/agent-sandboxes`);
      expect(listRes.statusCode).toEqual(200);
      expect(listRes.json().items).toHaveLength(1);

      // The lifecycle routes fetch the DevWorkspace before patching or
      // deleting it, so the fetch must resolve a sandbox-shaped object.
      getByName.mockResolvedValue(created);

      // start — the patched DevWorkspace reports a Ready condition
      const startedReadySandbox = {
        ...created,
        spec: { ...created.spec, started: true },
        status: { conditions: [{ type: 'Ready', status: 'True' }] },
      } as unknown as V1alpha2DevWorkspace;
      patch.mockResolvedValueOnce({ headers: {}, devWorkspace: startedReadySandbox });
      const startRes = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/${sandboxName}/start`);
      expect(startRes.statusCode).toEqual(200);
      expect(startRes.json().devWorkspace.spec.started).toBe(true);
      expect(startRes.json().status.status).toBe(AgentSandboxStatus.RUNNING);

      // stop — the DevWorkspace still exists, only spec.started changed
      patch.mockResolvedValueOnce({
        headers: {},
        devWorkspace: { ...created, spec: { ...created.spec, started: false } },
      });
      const stopRes = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/${sandboxName}/stop`);
      expect(stopRes.statusCode).toEqual(200);
      expect(stopRes.json().devWorkspace.spec.started).toBe(false);
      expect(stopRes.json().status.status).toBe(AgentSandboxStatus.STOPPED);

      // delete
      const deleteRes = await app
        .inject()
        .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/${sandboxName}`);
      expect(deleteRes.statusCode).toEqual(204);
    });

    test('start patches only spec.started to true', async () => {
      getByName.mockResolvedValueOnce(patchSandbox);
      const res = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1/start`);

      expect(res.statusCode).toEqual(200);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(patch).toHaveBeenCalledWith(namespace, 'sandbox-1', [
        { op: 'replace', path: '/spec/started', value: true },
      ]);
      // The default patch mock has spec.started true and no conditions yet.
      expect(res.json().status.status).toBe(AgentSandboxStatus.STARTING);
    });

    test('start returns a 400 field error when the agent sandbox feature is disabled', async () => {
      isAgentSandboxEnabled.mockReturnValueOnce(false);
      getByName.mockResolvedValueOnce(patchSandbox);

      const res = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1/start`);

      expect(res.statusCode).toEqual(400);
      expect(res.json().code).toBe('AgentSandboxDisabled');
      expect(patch).not.toHaveBeenCalled();
    });

    test('stop and delete still work while the agent sandbox feature is disabled', async () => {
      // The mock implementation set here would leak past this test through
      // jest.clearAllMocks (which does not reset implementations), so it is
      // restored in a finally block.
      isAgentSandboxEnabled.mockReturnValue(false);
      try {
        getByName.mockResolvedValue(patchSandbox);

        const stoppedSandbox = {
          ...patchSandbox,
          spec: { ...patchSandbox.spec, started: false },
        } as unknown as V1alpha2DevWorkspace;
        patch.mockResolvedValueOnce({ headers: {}, devWorkspace: stoppedSandbox });
        const stopRes = await app
          .inject()
          .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1/stop`);
        expect(stopRes.statusCode).toEqual(200);
        expect(patch).toHaveBeenCalledTimes(1);

        const deleteRes = await app
          .inject()
          .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1`);
        expect(deleteRes.statusCode).toEqual(204);
        expect(deleteSandbox).toHaveBeenCalledTimes(1);
      } finally {
        isAgentSandboxEnabled.mockReturnValue(true);
      }
    });

    test('stop patches only spec.started to false', async () => {
      getByName.mockResolvedValueOnce(patchSandbox);
      const stoppedSandbox = {
        ...patchSandbox,
        spec: { ...patchSandbox.spec, started: false },
      } as unknown as V1alpha2DevWorkspace;
      patch.mockResolvedValueOnce({ headers: {}, devWorkspace: stoppedSandbox });

      const res = await app
        .inject()
        .post(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1/stop`);

      expect(res.statusCode).toEqual(200);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(patch).toHaveBeenCalledWith(namespace, 'sandbox-1', [
        { op: 'replace', path: '/spec/started', value: false },
      ]);
      expect(res.json().status.status).toBe(AgentSandboxStatus.STOPPED);
      expect(deleteSandbox).not.toHaveBeenCalled();
    });

    test('delete removes the DevWorkspace and returns 204', async () => {
      getByName.mockResolvedValueOnce(patchSandbox);
      const res = await app
        .inject()
        .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1`);

      expect(res.statusCode).toEqual(204);
      expect(res.body).toEqual('');
      expect(deleteSandbox).toHaveBeenCalledTimes(1);
      expect(deleteSandbox).toHaveBeenCalledWith(namespace, 'sandbox-1');
    });

    test('delete without skipCleanup does not patch the DevWorkspace', async () => {
      getByName.mockResolvedValueOnce(patchSandbox);
      const res = await app
        .inject()
        .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1`);

      expect(res.statusCode).toEqual(204);
      expect(patch).not.toHaveBeenCalled();
      expect(deleteSandbox).toHaveBeenCalledTimes(1);
      expect(deleteSandbox).toHaveBeenCalledWith(namespace, 'sandbox-1');
    });

    test('delete with skipCleanup=true patches the annotation first, then deletes', async () => {
      const sandboxWithAnnotations = {
        ...patchSandbox,
        metadata: {
          ...patchSandbox.metadata,
          annotations: { 'existing.annotation': 'value' },
        },
      } as unknown as V1alpha2DevWorkspace;
      getByName.mockResolvedValueOnce(sandboxWithAnnotations);
      const res = await app
        .inject()
        .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1?skipCleanup=true`);

      expect(res.statusCode).toEqual(204);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(patch).toHaveBeenCalledWith(namespace, 'sandbox-1', [
        {
          op: 'add',
          path: '/metadata/annotations',
          value: {
            'existing.annotation': 'value',
            [AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION]: 'true',
          },
        },
      ]);
      expect(deleteSandbox).toHaveBeenCalledTimes(1);
      expect(deleteSandbox).toHaveBeenCalledWith(namespace, 'sandbox-1');
      expect(patch.mock.invocationCallOrder[0]).toBeLessThan(
        deleteSandbox.mock.invocationCallOrder[0],
      );
    });

    test('delete with skipCleanup=true patches only the annotation on a sandbox without annotations', async () => {
      getByName.mockResolvedValueOnce(patchSandbox);
      const res = await app
        .inject()
        .delete(`${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1?skipCleanup=true`);

      expect(res.statusCode).toEqual(204);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(patch).toHaveBeenCalledWith(namespace, 'sandbox-1', [
        {
          op: 'add',
          path: '/metadata/annotations',
          value: {
            [AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION]: 'true',
          },
        },
      ]);
      expect(deleteSandbox).toHaveBeenCalledTimes(1);
      expect(deleteSandbox).toHaveBeenCalledWith(namespace, 'sandbox-1');
    });

    test('delete returns a 400 for a skipCleanup value other than the literal "true"', async () => {
      const res = await app
        .inject()
        .delete(
          `${baseApiPath}/namespace/${namespace}/agent-sandboxes/sandbox-1?skipCleanup=bananas`,
        );

      expect(res.statusCode).toEqual(400);
      expect(getByName).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
      expect(deleteSandbox).not.toHaveBeenCalled();
    });

    test.each(lifecycleRequests)(
      '$label returns a typed 404 for a DevWorkspace that is not an agent sandbox',
      async ({ method, suffix }) => {
        getByName.mockResolvedValueOnce(regularDevWorkspace);

        const res = await app.inject({
          method,
          url: `${baseApiPath}/namespace/${namespace}/agent-sandboxes/regular${suffix}`,
        });

        expect(res.statusCode).toEqual(404);
        const body = res.json();
        expect(body.code).toBe('SandboxNotFound');
        expect(body.message).toBe('No agent sandbox named "regular" exists in this namespace.');
        expect(getByName).toHaveBeenCalledWith(namespace, 'regular');
        expect(patch).not.toHaveBeenCalled();
        expect(deleteSandbox).not.toHaveBeenCalled();
      },
    );

    test.each(lifecycleRequests)(
      '$label returns a typed 400 for a malformed sandbox name before any cluster access',
      async ({ method, suffix }) => {
        const res = await app.inject({
          method,
          url: `${baseApiPath}/namespace/${namespace}/agent-sandboxes/${encodeURIComponent('bad name!')}${suffix}`,
        });

        expect(res.statusCode).toEqual(400);
        const body = res.json();
        expect(body.code).toBe('InvalidSandboxName');
        expect(body.message).not.toContain('\n');
        expect(getByName).not.toHaveBeenCalled();
        expect(patch).not.toHaveBeenCalled();
        expect(deleteSandbox).not.toHaveBeenCalled();
      },
    );
  });
});

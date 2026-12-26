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
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  AgentSandboxErrorCode,
} from '@eclipse-che/common';

import {
  AgentSandboxValidationError,
  isAgentSandboxValidationError,
  sanitizeForErrorMessage,
} from '@/services/agentSandbox/errors';
import {
  assertAgentSandboxImagePinned,
  getAgentSandboxWorkloadKind,
  validateAgentSandboxDevWorkspace,
} from '@/services/agentSandbox/validation';

const PINNED_IMAGE = `quay.io/org/agent@sha256:${'a1b2c3d4'.repeat(8)}`;

function buildDevWorkspace(
  overrides: {
    attributes?: { [key: string]: string };
    components?: object[];
    devworkspaceId?: string;
  } = {},
): V1alpha2DevWorkspace {
  const template: { attributes?: object; components?: object[] } = {};
  if (overrides.attributes) {
    template.attributes = overrides.attributes;
  }
  if (overrides.components) {
    template.components = overrides.components;
  }

  return {
    spec: { template },
    status: overrides.devworkspaceId ? { devworkspaceId: overrides.devworkspaceId } : undefined,
  } as unknown as V1alpha2DevWorkspace;
}

describe('assertAgentSandboxImagePinned', () => {
  test('returns the digest-pinned image', () => {
    expect(assertAgentSandboxImagePinned(PINNED_IMAGE)).toBe(PINNED_IMAGE);
  });

  test('throws when the image is not configured', () => {
    try {
      assertAgentSandboxImagePinned(undefined);
      fail('expected assertAgentSandboxImagePinned to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.IMAGE_NOT_CONFIGURED,
      );
    }
  });

  test.each(['quay.io/org/agent:latest', 'quay.io/org/agent'])(
    'throws when the image is not pinned by digest (%s)',
    image => {
      try {
        assertAgentSandboxImagePinned(image);
        fail('expected assertAgentSandboxImagePinned to throw');
      } catch (e) {
        expect(isAgentSandboxValidationError(e)).toBe(true);
        expect((e as AgentSandboxValidationError).code).toBe(
          AgentSandboxErrorCode.IMAGE_WITHOUT_DIGEST,
        );
      }
    },
  );

  describe('digest reference anchoring', () => {
    const DIGEST = 'a1b2c3d4'.repeat(8);

    test('accepts a reference with a tag before the digest', () => {
      const image = `quay.io/org/agent:v1.2@sha256:${DIGEST}`;
      expect(assertAgentSandboxImagePinned(image)).toBe(image);
    });

    test('accepts a reference with a registry port', () => {
      const image = `localhost:5000/org/agent@sha256:${DIGEST}`;
      expect(assertAgentSandboxImagePinned(image)).toBe(image);
    });

    test.each([
      ['an uppercase hex digest', `quay.io/org/agent@sha256:${DIGEST.toUpperCase()}`],
      ['a bare digest with no reference before it', `@sha256:${DIGEST}`],
      ['a reference containing spaces', `bad image@sha256:${DIGEST}`],
      ['a reference with a trailing newline', `quay.io/org/agent@sha256:${DIGEST}\n`],
    ])('throws for %s', (_label: string, image: string) => {
      try {
        assertAgentSandboxImagePinned(image);
        fail('expected assertAgentSandboxImagePinned to throw');
      } catch (e) {
        expect(isAgentSandboxValidationError(e)).toBe(true);
        expect((e as AgentSandboxValidationError).code).toBe(
          AgentSandboxErrorCode.IMAGE_WITHOUT_DIGEST,
        );
      }
    });
  });
});

describe('sanitizeForErrorMessage', () => {
  test('truncates the value to 64 characters', () => {
    const long = 'x'.repeat(100);
    const sanitized = sanitizeForErrorMessage(long);
    expect(sanitized).toHaveLength(64);
    expect(sanitized).toBe(long.slice(0, 64));
  });

  test('removes control characters', () => {
    expect(sanitizeForErrorMessage('openai\nEVIL')).toBe('openaiEVIL');
    expect(sanitizeForErrorMessage('openai\u0007EVIL')).toBe('openaiEVIL');
    expect(sanitizeForErrorMessage('openai\u007fEVIL')).toBe('openaiEVIL');
  });

  test('leaves a short clean value untouched', () => {
    expect(sanitizeForErrorMessage('openai')).toBe('openai');
  });
});

describe('isAgentSandboxValidationError', () => {
  test('returns false for a plain error', () => {
    expect(isAgentSandboxValidationError(new Error('plain'))).toBe(false);
  });

  test('returns false for a value that is not an error', () => {
    expect(isAgentSandboxValidationError('not an error')).toBe(false);
  });

  test('returns true for an agent sandbox validation error', () => {
    const error = new AgentSandboxValidationError(
      AgentSandboxErrorCode.UNKNOWN_WORKLOAD_KIND,
      'invalid',
    );
    expect(isAgentSandboxValidationError(error)).toBe(true);
  });
});

describe('getAgentSandboxWorkloadKind', () => {
  test('reads the workload kind attribute', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
    });
    expect(getAgentSandboxWorkloadKind(devWorkspace)).toBe(AGENT_SANDBOX_WORKLOAD_KIND);
  });

  test('returns undefined when the attribute is absent', () => {
    expect(getAgentSandboxWorkloadKind(buildDevWorkspace())).toBeUndefined();
  });
});

describe('validateAgentSandboxDevWorkspace', () => {
  test('accepts a sandbox with the expected workload kind and one container component', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
      components: [{ name: 'agent', container: {} }],
    });
    expect(() => validateAgentSandboxDevWorkspace(devWorkspace)).not.toThrow();
  });

  test('throws when the workload kind attribute is missing', () => {
    const devWorkspace = buildDevWorkspace({
      components: [{ name: 'agent', container: {} }],
    });
    try {
      validateAgentSandboxDevWorkspace(devWorkspace);
      fail('expected validateAgentSandboxDevWorkspace to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.UNKNOWN_WORKLOAD_KIND,
      );
    }
  });

  test('throws when the workload kind attribute is not the expected kind', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'regular' },
      components: [{ name: 'agent', container: {} }],
    });
    try {
      validateAgentSandboxDevWorkspace(devWorkspace);
      fail('expected validateAgentSandboxDevWorkspace to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.UNKNOWN_WORKLOAD_KIND,
      );
    }
  });

  test('throws when a provisioned sandbox would change its workload kind', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
      components: [{ name: 'agent', container: {} }],
    });
    const existing = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'regular' },
      devworkspaceId: 'workspace-id',
    });
    try {
      validateAgentSandboxDevWorkspace(devWorkspace, existing);
      fail('expected validateAgentSandboxDevWorkspace to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.WORKLOAD_KIND_IMMUTABLE,
      );
    }
  });

  test('throws when a provisioned existing workspace carries no workload kind attribute', () => {
    // Converting a provisioned non-sandbox DevWorkspace into a sandbox is
    // rejected by design — delete and recreate instead.
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
      components: [{ name: 'agent', container: {} }],
    });
    const existing = buildDevWorkspace({
      devworkspaceId: 'workspace-id',
    });
    try {
      validateAgentSandboxDevWorkspace(devWorkspace, existing);
      fail('expected validateAgentSandboxDevWorkspace to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.WORKLOAD_KIND_IMMUTABLE,
      );
    }
  });

  test('allows changing the workload kind when the sandbox is not provisioned yet', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
      components: [{ name: 'agent', container: {} }],
    });
    const existing = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'regular' },
    });
    expect(() => validateAgentSandboxDevWorkspace(devWorkspace, existing)).not.toThrow();
  });

  test('throws when the devfile contains more than one container component', () => {
    const devWorkspace = buildDevWorkspace({
      attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
      components: [
        { name: 'agent', container: {} },
        { name: 'sidecar', container: {} },
      ],
    });
    try {
      validateAgentSandboxDevWorkspace(devWorkspace);
      fail('expected validateAgentSandboxDevWorkspace to throw');
    } catch (e) {
      expect(isAgentSandboxValidationError(e)).toBe(true);
      expect((e as AgentSandboxValidationError).code).toBe(
        AgentSandboxErrorCode.TOO_MANY_CONTAINER_COMPONENTS,
      );
    }
  });
});

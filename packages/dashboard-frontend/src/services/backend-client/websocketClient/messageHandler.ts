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

import { api, helpers } from '@eclipse-che/common';

export type ChannelListener = (message: api.webSocket.NotificationMessage) => void;

/**
 * This class allows to manage listeners and notify them.
 */
export class WebSocketMessageHandler {
  private readonly listeners: Map<api.webSocket.Channel, ChannelListener[]> = new Map();

  /**
   * Adds a listener on an event for the given channel.
   */
  public addListener(channel: api.webSocket.Channel, listener: ChannelListener): void {
    const listeners = this.listeners.get(channel) || [];
    listeners.push(listener);
    this.listeners.set(channel, listeners);
  }

  /**
   * `hasListener` returns true if there is at least one listener for the given channel.
   */
  public hasListener(channel: api.webSocket.Channel): boolean {
    return this.listeners.has(channel);
  }

  /**
   * Removes a listener.
   * Removing a listener that was never added is a no-op,
   * and a channel with no listeners left is dropped from the map.
   */
  public removeListener(channel: api.webSocket.Channel, listener: ChannelListener): void {
    const listeners = this.listeners.get(channel);
    if (listeners === undefined) {
      return;
    }

    const index = listeners.indexOf(listener);
    if (index !== -1) {
      listeners.splice(index, 1);
    }

    if (listeners.length === 0) {
      this.listeners.delete(channel);
    }
  }

  /**
   * Notifies all listeners for the given channel.
   * The listener list is snapshotted before dispatching, so a listener
   * removing another one mid-dispatch does not skip the remaining
   * listeners, and each listener runs in its own try/catch, so one
   * throwing listener does not abort the dispatch loop.
   */
  public notifyListeners(event: MessageEvent<string>): void {
    try {
      const dataMessage = this.parseMessageEvent(event);
      const { channel, message } = dataMessage;
      const listeners = [...(this.listeners.get(channel) ?? [])];
      listeners.forEach(listener => {
        try {
          listener(message);
        } catch (e) {
          console.warn(helpers.errors.getMessage(e), event.data);
        }
      });
    } catch (e) {
      console.warn(helpers.errors.getMessage(e), event.data);
    }
  }

  private parseMessageEvent(event: MessageEvent<string>): api.webSocket.EventData {
    let dataMessage: api.webSocket.EventData;
    try {
      dataMessage = JSON.parse(event.data);
    } catch (e) {
      throw new Error(`[WARN] Can't parse the WS message payload:`);
    }

    if (api.webSocket.isWebSocketEventData(dataMessage)) {
      return dataMessage;
    } else {
      throw new Error(`[WARN] Unexpected WS message payload:`);
    }
  }
}

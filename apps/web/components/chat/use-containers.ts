"use client";

import * as React from "react";
import type { ContainerInfo, ServerToClientEvents } from "@repo/shared";

import { ListSessionContainers, getSocket } from "@/socket";

export type { ContainerInfo };

/*
 * Fetches the containers for a session and keeps them live: a fresh list on
 * every (re)connect, plus whatever `createAgentContainer` reports as it runs.
 */
export function useSessionContainers(sessionId: string | null) {
  const [state, setState] = React.useState<{
    sessionId: string | null;
    containers: ContainerInfo[];
  }>({ sessionId: null, containers: [] });

  // Reset as soon as the session changes, instead of one render later from
  // an effect (which would briefly show the previous session's containers).
  if (state.sessionId !== sessionId) {
    setState({ sessionId, containers: [] });
  }

  React.useEffect(() => {
    if (!sessionId) return;

    const socket = getSocket();

    const onList: ServerToClientEvents["server:session:containers"] = (
      data,
    ) => {
      if (data.sessionId !== sessionId) return;
      setState({ sessionId, containers: data.containers });
    };

    const onCreated: ServerToClientEvents["server:container:created"] = (
      container,
    ) => {
      setState((prev) =>
        prev.sessionId !== sessionId || prev.containers.some((c) => c.id === container.id)
          ? prev
          : { sessionId, containers: [...prev.containers, container] },
      );
    };

    const refresh = () => ListSessionContainers(sessionId);

    socket.on("server:session:containers", onList);
    socket.on("server:container:created", onCreated);
    socket.on("connect", refresh);

    if (socket.connected) refresh();

    return () => {
      socket.off("server:session:containers", onList);
      socket.off("server:container:created", onCreated);
      socket.off("connect", refresh);
    };
  }, [sessionId]);

  return state.containers;
}

"use client";

import * as React from "react";
import { FileText, Loader2 } from "lucide-react";
import { useTheme } from "next-themes";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { ServerToClientEvents } from "@repo/shared";

import { ReadContainerFile, getSocket } from "@/socket";

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  md: "markdown",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  css: "css",
  scss: "scss",
  html: "markup",
  xml: "markup",
  sh: "bash",
  bash: "bash",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  toml: "toml",
  env: "bash",
};

function languageFor(path: string) {
  const name = path.split("/").pop() ?? path;
  if (name.toLowerCase() === "dockerfile") return "docker";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return LANGUAGE_BY_EXT[ext] ?? "text";
}

export type OpenFile = { containerId: string; path: string };

/*
 * Shows the content of whichever file the tree asked to open. The server's
 * `server:file:content`/`server:file:changes` events carry no container id,
 * so this trusts the single in-flight request the way the rest of the chat
 * socket layer trusts a single active run.
 */
export function FilePreview({ file }: { file: OpenFile | null }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const [preview, setPreview] = React.useState<{
    file: OpenFile | null;
    name: string;
    content: string | null;
  }>({ file: null, name: "", content: null });

  // Clear the stale preview the instant a different file is selected.
  if (preview.file !== file) {
    setPreview({ file, name: "", content: null });
  }

  React.useEffect(() => {
    if (!file) return;
    ReadContainerFile(file.containerId, file.path);
  }, [file]);

  React.useEffect(() => {
    if (!file) return;
    const socket = getSocket();

    const onContent: ServerToClientEvents["server:file:content"] = (data) => {
      setPreview((prev) =>
        prev.file === file
          ? { file, name: data.name, content: data.content }
          : prev,
      );
    };

    const onChanges: ServerToClientEvents["server:file:changes"] = (data) => {
      if (data.path !== file.path) return;
      setPreview((prev) =>
        prev.file === file ? { ...prev, content: data.content } : prev,
      );
    };

    socket.on("server:file:content", onContent);
    socket.on("server:file:changes", onChanges);

    return () => {
      socket.off("server:file:content", onContent);
      socket.off("server:file:changes", onChanges);
    };
  }, [file]);

  const { name, content } = preview;

  if (!file) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
        <FileText className="size-6" />
        <p>Select a file from a container to preview it here.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate text-sm font-medium">
          {name || file.path}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {content === null ? (
          <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading…
          </div>
        ) : (
          <SyntaxHighlighter
            language={languageFor(file.path)}
            style={dark ? oneDark : oneLight}
            showLineNumbers
            customStyle={{
              margin: 0,
              minHeight: "100%",
              borderRadius: 0,
              fontSize: "0.8125rem",
            }}
          >
            {content}
          </SyntaxHighlighter>
        )}
      </div>
    </div>
  );
}

"use client";
import WorkspaceView from "./workspace/WorkspaceView";
import { useWorkspaceController } from "./workspace/useWorkspaceController";
export default function Home() {
  return <WorkspaceView controller={useWorkspaceController()} />;
}

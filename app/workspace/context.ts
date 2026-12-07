import type { Dispatch, RefObject, SetStateAction } from "react";
import type { useInsurance } from "../hr/useInsurance";
import type { useLaborRead } from "../hr/useLaborRead";
import type { pageVersions, previewPageVersion } from "../workspace-restore";
import type { Data, Phase, Popup, Project } from "./model";
import type { WorkspaceState } from "./useWorkspaceState";

/** Dependencies shared by the controller's feature factories, never persisted. */
export type LiveWorkspaceContext = WorkspaceState & {
  initialData: Data;
  data: Data;
  hr: ReturnType<typeof useInsurance>;
  remoteLabor: ReturnType<typeof useLaborRead>;
  keys: string[];
  ph: Phase;
  project: Project;
  inHistory: boolean;
  dirty: boolean;
  selectedPhaseId: string;
  setData: Dispatch<SetStateAction<Data>>;
  setPopup: (next: Popup) => void;
  closeRevisionHistory: () => void;
  workspaceData: RefObject<Data>;
  workspaceChanges: RefObject<number>;
  employeeNumberReservation: RefObject<number>;
  saveInFlight: RefObject<boolean>;
  selectedVersion: ReturnType<typeof pageVersions>[number] | null;
  versionPreview: ReturnType<typeof previewPageVersion<Data>>;
};

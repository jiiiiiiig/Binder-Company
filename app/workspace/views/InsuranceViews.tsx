"use client";
import InsuranceDocuments from "../../hr/InsuranceDocuments";
import InsuranceNameLinksPanel from "../../hr/InsuranceNameLinksPanel";
import InsurancePanel from "../../hr/InsurancePanel";
import PayrollPanel from "../../hr/PayrollPanel";
import type { WorkspaceController } from "../useWorkspaceController";
type Props = {
  controller: Pick<
    WorkspaceController,
    "data" | "hr" | "setHrDirty" | "tab" | "viewer"
  >;
};
export default function InsuranceViews({ controller }: Props) {
  const { data, hr, setHrDirty, tab, viewer } = controller;
  if (!viewer) return null;
  return (
    <>
      {tab === "insurance" && viewer.role !== "viewer" && (
        <>
          {hr.error && (
            <p className="hr-error" role="alert">
              {hr.error}
            </p>
          )}
          <InsurancePanel
            role={viewer.role}
            notices={hr.notices}
            employees={data.employees}
            onNotices={hr.setNotices}
            onDirtyChange={setHrDirty}
          />
          <InsuranceDocuments
            role={viewer.role}
            projects={data.projects}
            employees={data.employees}
            originals={hr.originals}
            nameLinks={hr.nameLinks}
            revision={hr.revision}
            onChanged={hr.evidenceChanged}
          />
          <InsuranceNameLinksPanel
            role={viewer.role}
            employees={data.employees}
            onSaved={hr.changed}
          />
        </>
      )}
      {tab === "payroll" && viewer.role !== "viewer" && (
        <>
          {hr.error && (
            <p className="hr-error" role="alert">
              {hr.error}
            </p>
          )}
          <PayrollPanel
            employees={data.employees}
            notices={hr.notices}
            profiles={hr.profiles}
            onProfiles={hr.setProfiles}
            onDirtyChange={setHrDirty}
          />
        </>
      )}
    </>
  );
}

"use client";
import type * as React from "react";
import { useMemo, useState } from "react";
import { projectInfoVersions } from "../../project-info-history";
import { sortProjects } from "../../project-order";
import WorkspaceRevisionHistory, {
  RevisionButton,
} from "../../WorkspaceRevisionHistory";
import { emptyRates } from "../calendar";
import { monthsBetween } from "../data";
import { phase } from "../demo-data";
import { tk, won } from "../format";
import type { Data, Popup, Project } from "../model";

export function ProjectInfoTable({
  data,
  setData,
  setPopup,
  hideCompleted,
  onToggleCompleted,
  onOpenSummary,
}: {
  data: Data;
  setData: React.Dispatch<React.SetStateAction<Data>>;
  setPopup: (p: Popup) => void;
  hideCompleted: boolean;
  onToggleCompleted: () => void;
  onOpenSummary: () => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    null,
  );
  const versions = useMemo(
    () => projectInfoVersions(data.history ?? []),
    [data.history],
  );
  const selectedVersion = showHistory
    ? (versions.find((version) => version.id === selectedVersionId) ??
      versions[0] ??
      null)
    : null;
  const labels = [
      "상태",
      "별명",
      "참여형태",
      "3책5공",
      "인건비 계산",
      "연구책임자",
      "과제명",
      "과제번호",
      "사업명",
      "소관부처",
      "전문기관",
      "집행처",
      "회계법인",
      "기간",
      "개월",
      "총정부지원금",
      "우리정부지원금",
      "참여기관",
      "매출액",
      "고용",
    ],
    defaultWidths = [
      90, 110, 100, 75, 85, 145, 230, 155, 200, 125, 160, 100, 145, 120, 70,
      145, 145, 220, 120, 80,
    ],
    storedWidths = data.settings?.projectWidths,
    widths =
      storedWidths?.length === labels.length
        ? storedWidths
        : storedWidths?.length === labels.length - 1
          ? [...storedWidths.slice(0, 4), 85, ...storedWidths.slice(4)]
          : defaultWidths;
  const resize = (i: number, e: React.PointerEvent) => {
    const start = e.clientX,
      w = widths[i];
    const move = (x: PointerEvent) =>
      setData((d) => {
        const current = d.settings?.projectWidths,
          base = current?.length === labels.length ? current : widths,
          a = [...base];
        a[i] = Math.max(55, w + x.clientX - start);
        return { ...d, settings: { ...d.settings, projectWidths: a } };
      });
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  const addProject = () => {
    const id = `P-${Date.now()}`,
      draft: Project = {
        id,
        managementNo: "",
        alias: "새 과제",
        name: "",
        status: "지원중",
        role: "주관",
        threeFive: false,
        lead: "",
        ourLead: "",
        number: "",
        program: "",
        ministry: "",
        agency: "",
        agencyMemo: "",
        submission: "",
        payment: "",
        accounting: "",
        accountingMemo: "",
        start: "2026-01",
        end: "2026-12",
        governmentTotal: 0,
        ourGovernment: 0,
        participants: "",
        sales: 0,
        employment: 0,
        multiplier: false,
        fundingStandard: "innovation",
        phases: [phase("1차년도", "2026-01", "2026-12", 0, 0)],
        allocations: data.employees.map((e) => ({
          employeeId: e.id,
          kind: "미참여",
          youthNew: false,
          rates: emptyRates(),
        })),
        lines: [],
      };
    setPopup({ type: "project", projectId: id, draft });
  };
  const projects = sortProjects(
    data.projects.filter(
      (project) => !hideCompleted || project.status !== "수행완료",
    ),
  );
  const columns: {
    fields: string[];
    cell: (project: Project) => React.ReactNode;
  }[] = [
    {
      fields: ["status"],
      cell: (p) => (
        <span className={`project-status-text s-${p.status}`}>{p.status}</span>
      ),
    },
    {
      fields: ["alias"],
      cell: (p) => (
        <button
          className={`alias-link project-status-alias s-${p.status}`}
          onClick={() => setPopup({ type: "project", projectId: p.id })}
        >
          {p.alias}
        </button>
      ),
    },
    { fields: ["role"], cell: (p) => p.role },
    { fields: ["threeFive"], cell: (p) => (p.threeFive ? "O" : "X") },
    {
      fields: ["laborMethod"],
      cell: (p) =>
        p.laborMethod === "actual-insurance"
          ? "4대보험"
          : p.multiplier
            ? "1.1배"
            : "1배",
    },
    {
      fields: ["lead", "ourLead"],
      cell: (p) =>
        p.role === "주관" || p.role === "주관(단독)" ? (
          p.ourLead
        ) : (
          <>
            <span>주관 {p.lead}</span>
            <br />
            <span>
              {p.role} {p.ourLead}
            </span>
          </>
        ),
    },
    { fields: ["name"], cell: (p) => p.name },
    { fields: ["number"], cell: (p) => p.number },
    { fields: ["program"], cell: (p) => p.program },
    { fields: ["ministry"], cell: (p) => p.ministry },
    { fields: ["agency", "agencyMemo"], cell: (p) => p.agency },
    { fields: ["payment"], cell: (p) => p.payment },
    { fields: ["accounting", "accountingMemo"], cell: (p) => p.accounting },
    {
      fields: ["start", "end", "periods"],
      cell: (p) => (
        <>
          {p.start}
          <br />~ {p.end}
        </>
      ),
    },
    { fields: ["start", "end"], cell: (p) => monthsBetween(p.start, p.end) },
    { fields: ["governmentTotal"], cell: (p) => won(p.governmentTotal) },
    { fields: ["ourGovernment"], cell: (p) => won(p.ourGovernment) },
    { fields: ["participants"], cell: (p) => p.participants },
    { fields: ["sales"], cell: (p) => won(p.sales) },
    { fields: ["employment"], cell: (p) => tk(p.employment) },
  ];
  const changesByProject = new Map(
    selectedVersion?.items.map((item) => [
      item.projectId,
      new Set(item.changes.map((change) => change.field)),
    ]),
  );
  return (
    <section
      className={
        showHistory
          ? "project-info-v5 workspace-with-revisions"
          : "project-info-v5"
      }
    >
      <div className="revision-workspace">
        <div className="section-head">
          <div>
            <h2>과제정보</h2>
            <p>
              열 경계를 끌어 너비를 조정할 수 있으며, 별명을 누르면 수정됩니다.
            </p>
          </div>
          <div className="project-info-actions">
            <button
              type="button"
              className="ghost"
              aria-controls="project-info-rows"
              onClick={onToggleCompleted}
            >
              {hideCompleted ? "수행완료 표시" : "수행완료 숨기기"}
            </button>
            <RevisionButton
              onClick={() => {
                setSelectedVersionId(null);
                setShowHistory(true);
              }}
            />
            <button type="button" className="primary" onClick={addProject}>
              + 과제 추가
            </button>
          </div>
        </div>
        {selectedVersion && (
          <p className="revision-preview-note">
            선택한 저장에서 변경된 칸을 노란색으로 표시합니다. 변경 전·후 값은
            이력 상세에서 볼 수 있습니다.
          </p>
        )}
        {hideCompleted && projects.length === 0 && data.projects.length > 0 && (
          <p role="status">수행완료 과제를 숨겼습니다.</p>
        )}
        <div className="table-wrap">
          <table
            style={
              {
                minWidth: widths.reduce((s, n) => s + n, 0),
                "--project-status-width": `${widths[0]}px`,
              } as React.CSSProperties
            }
          >
            <colgroup>
              {widths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {labels.slice(0, 18).map((label, index) => (
                  <th rowSpan={2} key={label}>
                    {label}
                    <i
                      className="resize-handle"
                      onPointerDown={(event) => resize(index, event)}
                    />
                  </th>
                ))}
                <th colSpan={2}>이 과제로 발생한</th>
              </tr>
              <tr className="sub-header">
                {labels.slice(18).map((label, index) => (
                  <th key={label}>
                    {label}
                    <i
                      className="resize-handle"
                      onPointerDown={(event) => resize(18 + index, event)}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody id="project-info-rows">
              {projects.map((project) => {
                const changes = changesByProject.get(project.id);
                return (
                  <tr
                    key={project.id}
                    className={
                      changes?.has("registration")
                        ? "revision-row-changed"
                        : undefined
                    }
                  >
                    {columns.map((column) => (
                      <td
                        key={column.fields.join(":")}
                        className={
                          column.fields.some((field) => changes?.has(field))
                            ? "revision-changed"
                            : undefined
                        }
                      >
                        {column.cell(project)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {showHistory && (
        <WorkspaceRevisionHistory
          title="과제정보"
          versions={versions}
          selected={selectedVersion}
          onSelect={(id) =>
            setSelectedVersionId(id === versions[0]?.id ? null : id)
          }
          onClose={() => setShowHistory(false)}
          onOpenSummary={onOpenSummary}
          reviewOnly
          canEdit={false}
          canRestore={false}
          dirty={false}
          restorable={false}
          partialLegacy={false}
          busy={false}
          revisionStamp={null}
          restoreMessage=""
          onRestore={() => {}}
        />
      )}
    </section>
  );
}

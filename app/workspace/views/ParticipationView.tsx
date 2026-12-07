"use client";
import type { ReactNode } from "react";
import Grid from "../../TimelineGrid";
import SectionHead from "../../ui/WorkspaceSection";
import { DATA_START_YEAR } from "../calendar";
import { active } from "../data";
import { percent } from "../format";
import type { Employee } from "../model";
import type { WorkspaceController } from "../useWorkspaceController";
type Props = {
  controller: Pick<
    WorkspaceController,
    | "data"
    | "includeApplying"
    | "keys"
    | "openRateDetail"
    | "rateBreakdown"
    | "rateSum"
    | "setIncludeApplying"
    | "tab"
    | "year"
  >;
  person: (
    employee: Employee,
    muted?: boolean,
    phaseTotal?: number,
  ) => ReactNode;
  title: ReactNode;
};
export default function ParticipationView({
  controller,
  person,
  title,
}: Props) {
  const {
    data,
    includeApplying,
    keys,
    openRateDetail,
    rateBreakdown,
    rateSum,
    setIncludeApplying,
    tab,
    year,
  } = controller;
  return (
    <>
      {tab === "rates" && (
        <SectionHead
          title="전체 과제 참여율"
          sub={`${DATA_START_YEAR}년부터의 참여율을 확인합니다. 접속 시 현재 연도 1월부터 먼저 보이며, 지원중 과제는 과제별로 선택합니다.`}
          right={
            data.projects.some((p) => p.status === "지원중") ? (
              <div className="applying-box">
                <b>지원 중 과제 포함</b>
                <div className="applying-list">
                  {data.projects
                    .filter((p) => p.status === "지원중")
                    .map((p) => (
                      <label className="include" key={p.id}>
                        <input
                          type="checkbox"
                          checked={
                            Array.isArray(includeApplying) &&
                            includeApplying.includes(p.id)
                          }
                          onChange={(e) =>
                            setIncludeApplying((a: string[]) =>
                              e.target.checked
                                ? [...a, p.id]
                                : a.filter((x) => x !== p.id),
                            )
                          }
                        />
                        {p.alias} 포함
                      </label>
                    ))}
                </div>
              </div>
            ) : null
          }
        >
          <div className="rates-grid">
            <Grid
              layoutKey="rates"
              focusYear={year}
              monthKeys={keys}
              heads={["직원", ...keys.map((k) => `${Number(k.slice(5))}월`)]}
            >
              {data.employees
                .filter((e) => !e.hidden)
                .map((e) => (
                  <tr key={e.id}>
                    <th className="sticky name">{person(e)}</th>
                    {keys.map((k) => {
                      const r = rateSum(e, k),
                        details = rateBreakdown(e, k),
                        hoverText = details.length
                          ? details
                              .map(
                                (item) =>
                                  `${item.project} · ${item.kind} ${percent(item.rate)}`,
                              )
                              .join("\n")
                          : "참여 과제 없음";
                      return !active(e, k) ? (
                        <td className="disabled" key={k}>
                          —
                        </td>
                      ) : (
                        <td
                          className={`rate-summary ${r > 100 ? "over-rate" : ""}`}
                          style={
                            r <= 100
                              ? {
                                  background: `color-mix(in srgb,#ef6b73 ${Math.max(0, 100 - r)}%,white)`,
                                }
                              : undefined
                          }
                          key={k}
                        >
                          <button
                            type="button"
                            className="rate-summary-trigger"
                            title={hoverText}
                            aria-label={`${e.name} ${k} 참여율 상세`}
                            onClick={() =>
                              openRateDetail({
                                employeeName: e.name,
                                month: k,
                                items: details,
                              })
                            }
                          >
                            <strong>{percent(r)}</strong>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </Grid>
          </div>
        </SectionHead>
      )}
    </>
  );
}

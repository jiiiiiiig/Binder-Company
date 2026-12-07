"use client";
import type { ReactNode } from "react";
import Grid from "../../TimelineGrid";
import SectionHead from "../../ui/WorkspaceSection";
import { ym } from "../calendar";
import { active } from "../data";
import { num, tk, won } from "../format";
import type { Employee } from "../model";
import type { WorkspaceController } from "../useWorkspaceController";
type Props = {
  controller: Pick<
    WorkspaceController,
    | "addEmployee"
    | "analysis"
    | "data"
    | "keys"
    | "salaryChange"
    | "setPopup"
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
export default function SalaryView({ controller, person, title }: Props) {
  const {
    addEmployee,
    analysis,
    data,
    keys,
    salaryChange,
    setPopup,
    tab,
    year,
  } = controller;
  return (
    <>
      {tab === "salary" && (
        <SectionHead
          title="월별 기본급"
          sub="직원 이름을 눌러 입·퇴사 정보를 수정합니다. 모든 인건비는 천원 단위입니다."
          right={
            <div className="salary-tools">
              <button
                className="ghost"
                onClick={() => setPopup({ type: "hidden" })}
              >
                숨김 해제
              </button>
              <button className="primary" onClick={addEmployee}>
                + 직원 추가
              </button>
            </div>
          }
        >
          <Grid
            layoutKey="salary"
            focusYear={year}
            monthKeys={keys}
            heads={["직원", ...keys.map((k) => `${Number(k.slice(5))}월`)]}
          >
            {data.employees
              .filter((e) => !e.hidden)
              .map((e) => (
                <tr key={e.id}>
                  <th className="sticky name">{person(e)}</th>
                  {keys.map((k) =>
                    !active(e, k) ? (
                      <td className="disabled" key={k}>
                        —
                      </td>
                    ) : (
                      <td
                        className={(() => {
                          const [y, m] = k.split("-").map(Number),
                            prev = ym(
                              m === 1 ? y - 1 : y,
                              m === 1 ? 12 : m - 1,
                            );
                          return k === e.joined ||
                            (e.salaries[prev] != null &&
                              e.salaries[k] !== e.salaries[prev])
                            ? "changed"
                            : "";
                        })()}
                        key={k}
                      >
                        <input
                          className="amount-input"
                          inputMode="numeric"
                          value={tk(e.salaries[k] || 0)}
                          onChange={(x) =>
                            salaryChange(e, k, num(x.target.value))
                          }
                        />
                      </td>
                    ),
                  )}
                </tr>
              ))}
            <tr className="salary-total">
              <th className="sticky name">월 급여 합계</th>
              {analysis.map((a, i) => (
                <td key={i}>{tk(a.total)}</td>
              ))}
            </tr>
            <tr className="analysis-title">
              <th className="sticky name">월별 인건비 충당 분석</th>
              <td colSpan={keys.length}>
                현금·현물 합은 과제별 인건비 계산액 · 미확인 보험료만 0원으로
                합산하며 자료 입력 시 다시 계산 · 못 채운 금액은 기본급 기준 ·
                단위 천원
              </td>
            </tr>
            {[
              ["과제비로 못 채운 금액", "uncovered"],
              ["현물 합", "inkind"],
              ["현물 합 + 못 채운 금액", "combined"],
              ["현금 합", "cash"],
            ].map(([n, k]) => (
              <tr key={k}>
                <th className="sticky name">{n}</th>
                {analysis.map((a, i) => {
                  const amount =
                    k === "uncovered"
                      ? Math.round(a.uncovered * 1000)
                      : k === "combined"
                        ? a.inkind === null
                          ? null
                          : a.inkind + Math.round(a.uncovered * 1000)
                        : a[k as "cash" | "inkind"];
                  const detail =
                    amount === null
                      ? "과제별 인건비 계산 자료 확인 필요"
                      : won(amount) +
                        (a.insuranceZeroApplied
                          ? " · 미확인 보험료 0원 적용 · " +
                            a.issues.join(" · ")
                          : "");
                  return (
                    <td
                      key={i}
                      data-month={keys[i]}
                      data-payroll-total={k}
                      title={detail}
                    >
                      {amount === null
                        ? "확인 필요"
                        : tk(Math.floor(amount / 1000))}
                      {amount !== null && k === "cash" && (
                        <small className="salary-analysis-detail is-amount">
                          {won(amount)}
                        </small>
                      )}
                      {amount !== null &&
                        a.insuranceZeroApplied &&
                        k !== "uncovered" && (
                          <small className="salary-analysis-detail">
                            미확인 보험료 0원 적용
                          </small>
                        )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </Grid>
        </SectionHead>
      )}
    </>
  );
}

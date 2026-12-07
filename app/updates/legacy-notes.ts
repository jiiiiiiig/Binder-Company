import type {AppNotification} from '../notifications/model';

/** Historical software notes, copied without changing existing IDs or text. */
export function legacyUpdateNotifications():AppNotification[]{
 const found:AppNotification[]=[];
  found.push({id:"release:2026-10-30-contract-navigation",createdAt:"2026-10-30T17:00:00+09:00",level:"업데이트",title:"계약 중심 화면·전체 설정",detail:"매출·매입 메뉴를 계약·거래관리와 전체 현황으로 정리했습니다. 계약 안에서 계산서·분할 입출금·증빙·변경 이력을 확인하며, 권한은 BINDER 전체 설정 한곳에서 업무별로 관리합니다. 기존 업무 자료와 권한은 그대로 유지됩니다."});
  found.push({id:"release:2026-10-30-finance",createdAt:"2026-10-30T18:00:00+09:00",level:"업데이트",title:"매출·매입관리 메뉴 추가",detail:"계약·세금계산서·분할 입출금·감액 상계·연간 예상과 비공개 증빙 저장을 추가했습니다. 엑셀은 원본 대조 후 선택 반영하며, 매출·매입 권한은 HR·과제와 별도로 관리합니다. 기존 HR·과제 자료는 변경하지 않습니다."});
  found.push({id:"release:2026-10-29-researcher-warning-groups",createdAt:"2026-10-29T17:05:00+09:00",level:"업데이트",title:"참여연구원현황표 경고 간소화",detail:"기존 방식 지급액의 보험료 합산 한도 초과 경고를 직원별 해당 월(YYMM)로 묶어 표시합니다. 같은 설명을 반복하지 않으며 지급액·한도액·기존 등록 자료는 변경하지 않습니다."});
  found.push({id:"release:2026-10-29-insurance-bulk-download",createdAt:"2026-10-29T15:49:00+09:00",level:"업데이트",title:"4대보험 마스킹 여러 월 ZIP 다운로드",detail:"기간 또는 개별 월을 여러 개 선택해 미리보기 확인 없이 바로 내려받습니다. ‘과제명 4대보험고지내역 마스킹.zip’ 안에 월별 폴더와 건강·고용·연금·산재 PDF가 들어갑니다. 월마다 참여인력을 따로 적용하며 원본과 기존 자료는 변경하지 않습니다."});
  found.push({id:"release:2026-10-29-researcher-excel-compatibility",createdAt:"2026-10-29T15:34:00+09:00",level:"업데이트",title:"참여연구원현황표 Excel 열기 오류 수정",detail:"Excel에서 파일 복구 오류를 일으킨 XML 요소 순서를 수정했습니다. 파일명은 ‘과제명 참여연구원현황표 연차시작연도_오늘날짜.xlsx’로 통일하며 날짜는 한국 기준입니다. 월별 상태 색상·계산식과 기존 등록 자료는 유지합니다."});
  found.push({id:"release:2026-10-29-researcher-basic-form",createdAt:"2026-10-29T15:10:00+09:00",level:"업데이트",title:"참여연구원현황표 기본양식·월별 상태 표시",detail:"첨부 기본양식의 서식을 적용하고 월 표기를 ‘26년 1월’로 줄였습니다. 확정값은 초록색, 예측값은 흰색, 미참여 월은 회색 빈칸으로 표시합니다. 참여 중인 0% 월은 급여·보험 정보와 집행액 0원을 작성하며, 인원별·현금·현물 합계에 모두 반영합니다. 기존 등록 데이터는 변경하지 않습니다."});
  found.push({id:"release:2026-10-29-normal-month-insurance",createdAt:"2026-10-29T14:28:00+09:00",level:"업데이트",title:"미고지월 보험료 정상 1개월 예측",detail:"실제 고지금액은 그대로 보존하고 미고지월만 급여·비과세·확인된 요율 기준의 정상 1개월분으로 예측합니다. 2개월 소급·정산 고지액을 이후 달에 반복하지 않으며, 급여대장·과제별 인건비·엑셀 합계와 서버 계산에 동일하게 반영합니다. 미확정 미래 요율·상하한은 최신 확인값 기준의 예상액입니다."});
  found.push({id:"release:2026-10-29-health-personal-basis",createdAt:"2026-10-29T14:04:00+09:00",level:"업데이트",title:"건강·요양 산정 기준 및 입사월 미고지 처리 수정",detail:"건강·장기요양 PDF의 개인 부담 기재액을 반으로 나누지 않고 개인·회사에 각각 동일하게 적용합니다. 입사월의 실제 고지서에 직원이 없는 경우만 그달 0원으로 처리하고 다음 달 고지액은 그대로 반영합니다. 지정된 개인별 비과세 설정도 적용 시점에 맞춰 반영했습니다."});
  found.push({id:"release:2026-10-29-health-name-heading",createdAt:"2026-10-29T13:27:00+09:00",level:"업데이트",title:"건강보험 성명 없는 페이지 제외",detail:"요청하신 대로 건강보험 PDF는 ‘성명’ 열 제목이 없는 장을 건너뛰고 직원 표가 있는 장만 읽습니다. 안내문 별도 판별은 제거했으며, 원본 페이지 번호·마스킹 좌표와 기존 등록 금액은 유지합니다."});
  found.push({id:"release:2026-10-29-health-guidance",createdAt:"2026-10-29T12:40:00+09:00",level:"업데이트",title:"건강보험 안내문·정산 행 인식 수정",detail:"건강보험 PDF의 마지막 안내문·인쇄 버튼 페이지를 직원 표로 읽어 성명 열 오류가 나던 문제를 수정했습니다. 동일 증번호·주민번호와 확인된 서로 다른 정산 사유가 일치하는 행만 건강·요양 금액을 합산하며, 마스킹할 원본 행 위치는 모두 보존합니다. 기존 등록 금액은 변경하지 않습니다."});
  found.push({id:"release:2026-10-29-insurance-exclusions",createdAt:"2026-10-29T12:00:00+09:00",level:"업데이트",title:"보험 PDF 지난 선택 재사용·원본 보관 안내",detail:"직원 연결·‘해당 없음’을 기억하고, 다음 업로드 시작 시 지난 선택을 한 번에 확인해 재사용하거나 다시 선택합니다. PDF 원본은 업로드한 탭에만 임시 보관하며, 새로고침·종료 시 연결이 해제되고 다른 탭·PC에는 공유되지 않는다는 안내를 추가했습니다. 보험 금액은 유지됩니다."});
  found.push({id:"release:2026-10-29-insurance-empty-pages",createdAt:"2026-10-29T11:35:00+09:00",level:"업데이트",title:"보험 PDF 빈 페이지 인식 오류 수정",detail:"인쇄 머리말·꼬리말만 있는 빈 페이지 때문에 성명 열 오류가 나던 문제를 수정했습니다. 본문과 그림을 확인한 빈 페이지만 제외하며, 직원 행·금액과 마스킹 좌표는 그대로 유지합니다."});
  found.push({id:"release:2026-10-29-insurance-name-links",createdAt:"2026-10-29T10:45:00+09:00",level:"업데이트",title:"보험 PDF 직원 연결 재사용",detail:"일괄 업로드의 직원 연결 팝업에서 한 번 연결해 최종 등록하면, 다음 파일과 이후 업로드에서도 같은 문서 이름을 자동 연결합니다. 취소·기존 유지 시에는 연결을 저장하지 않습니다."});
  found.push({id:"release:2026-10-28-insurance-bulk",createdAt:"2026-10-28T13:05:00+09:00",level:"업데이트",title:"보험내역 가로 월별 표·PDF 일괄 업로드",detail:"급여표와 같은 연·월 가로 표에 내역없음·금액등록·원본연결 상태를 표시합니다. 파일명과 무관하게 PDF 내용으로 종류·월을 자동 분류해 선택한 파일만 등록하며, 기존 자료와 다른 항목은 비교 팝업으로 확인합니다. 증빙 ZIP에는 PDF 4개만 포함합니다."});
  found.push({id:"release:2026-10-28-insurance-usability",createdAt:"2026-10-28T13:00:00+09:00",level:"업데이트",title:"보험내역 업로드·급여 자동 계산 개선",detail:"월별 표에서 보험 PDF를 등록하고 직원은 자동 연결합니다. 기존 자료와 다른 항목만 팝업으로 확인합니다. 개인 설정 저장 없이 기본 비과세로 세금·실지급액을 계산하며 대표자 고용·산재는 0원 처리합니다. PDF 전체 페이지 검증과 불필요한 안내 정리도 반영했습니다."});
  found.push({id:"release:2026-10-28-hr-defaults",createdAt:"2026-10-28T12:00:00+09:00",level:"업데이트",title:"인건비 3가지 방식·비과세 기본값",detail:"퇴직급여 포함 체크를 없애고 1배·1.1배·실제 4대보험으로 정리했습니다. 퇴직급여는 직원별 실제 입사일과 연차에 따라 자동 판단합니다. 식대 20만원·육아 0원은 수정 가능한 기본값이며 저장된 개인 설정은 유지합니다."});
  found.push({id:"release:2026-10-27-insurance-payroll",createdAt:"2026-10-27T12:00:00+09:00",level:"업데이트",title:"보험자료·급여대장·과제 인건비",detail:"보험 PDF를 브라우저에서 처리하고 확인한 금액만 저장합니다. 기존 방식과 실제 보험료 방식을 과제별로 선택하며, 월별 증빙 마스킹·연차별 현황표·청년의무 자리 관리를 추가했습니다. 청년의무 100%는 표와 합계에 동일하게 반영됩니다."});
  found.push({
    id:"release:2026-09-11-detailed-budget-history",
    createdAt:"2026-09-11T11:20:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"History에서 연차 현금·현물 총액, 인건비 예산과 계속비의 변경 전·후 금액을 정확히 확인할 수 있게 개선했습니다.",
  });
  found.push({
    id:"release:2026-09-01-google-account-switch",
    createdAt:"2026-09-01T12:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"로그인과 계정 전환 시 Google 계정 선택창을 항상 표시하고, 접근 권한이 없는 계정에서도 다른 회사 계정으로 바로 전환할 수 있게 했습니다.",
  });
  found.push({
    id:"release:2026-08-31-live-payroll-coverage",
    createdAt:"2026-08-31T12:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"급여표의 과제비 충당 분석을 직원별 기본급 기준으로 즉시 다시 계산하도록 수정해, 1.1배 과제의 추가 집행액이 다른 직원의 부족액을 상쇄하지 않게 했습니다.",
  });
  found.push({
    id:"release:2026-08-26-frozen-project-grids-and-coverage",
    createdAt:"2026-08-26T17:30:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제정보의 제목행·상태·별명을 고정하고, 과제별 화면 상단을 압축했으며, 인건비 표의 년·월 고정과 월별 현금·현물 합계 계산을 바로잡았습니다.",
  });
  found.push({
    id:"release:2026-08-14-responsive-tables",
    createdAt:"2026-08-14T18:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제 참여기간·연차 설정을 복원하고, 과제정보를 제외한 표에 반응형 너비와 직접 열 너비 조정 기능을 추가했습니다.",
  });
  found.push({
    id:"release:2026-08-14-employee-id-order",
    createdAt:"2026-08-14T20:40:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"급여표·참여율표·과제별 인건비의 직원을 사번순으로 동일하게 정렬하고, 사번 수정 후에도 즉시 재정렬되도록 개선했습니다.",
  });
  found.push({
    id:"release:2026-08-14-project-status-colors",
    createdAt:"2026-08-14T21:10:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제정보의 상태·별명 버튼에 상태별 색상을 적용하고, 과제별 인건비·사업비의 과제 선택창을 연차 선택창과 같은 크기로 키웠습니다.",
  });
  found.push({
    id:"release:2026-08-14-collaborative-manual-save",
    createdAt:"2026-08-14T22:20:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"자동 저장을 페이지 수기 저장으로 바꾸고, 다른 사용자의 변경사항은 항목별로 병합하며 같은 항목만 선택해서 해결하도록 개선했습니다.",
  });
  found.push({
    id:"release:2026-08-14-recent-project-current-phase",
    createdAt:"2026-08-14T23:20:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 인건비·사업비에서 최근 본 과제를 기억하고 오늘과 맞는 연차를 자동 선택하며, 급여·참여율 표를 더 촘촘하게 정리했습니다.",
  });
  found.push({
    id:"release:2026-08-18-funding-standard-carryover",
    createdAt:"2026-08-18T18:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제정보에 연구비 기준(혁신법·환경부·창진원)을 추가하고, 기준별 사업비 비목과 연차별 계속비(현금) 계획·합계·집행률 계산을 지원합니다.",
  });
  found.push({
    id:"release:2026-08-21-phase-expense-multiplier",
    createdAt:"2026-08-21T18:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"사업비 내역을 연차별로 분리하고, 인건비 1.1배 적용과 천원 미만 절사 계산을 추가했으며 급여·참여율·과제별 인건비 표를 더 촘촘하게 정리했습니다.",
  });
  found.push({
    id:"release:2026-08-21-historical-years-phase-total",
    createdAt:"2026-08-21T21:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"2024년부터의 급여·참여율을 저장할 수 있고, 접속 시 현재 연도부터 바로 보입니다. 과제별 인건비에 직원별 연차 합계를 추가하고 참여율 소수점 올림 오차를 수정했습니다.",
  });
  found.push({
    id:"release:2026-08-21-labor-phase-sticky-columns",
    createdAt:"2026-08-21T22:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 인건비는 선택한 연차의 월만 표시하고, 가로 이동 중에도 구분·직원 열을 함께 고정합니다. 급여표와 참여율표의 직원 머리글도 고정했습니다.",
  });
  found.push({
    id:"release:2026-08-21-responsive-labor-scroll",
    createdAt:"2026-08-21T23:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 인건비 표가 작은 화면에서도 가로로 이동하도록 개선했습니다. 연구비 기준 변경 시 기존 사업비 내역도 새 기준 비목으로 옮겨져 숨은 금액이 집행액에 남지 않습니다.",
  });
  found.push({
    id:"release:2026-08-21-owner-access-management",
    createdAt:"2026-08-21T23:30:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"관리자 전용 권한 관리 화면을 추가했습니다. 허용할 Google 계정과 조회 전용·수정 가능 권한, 접속 허용 상태를 관리할 수 있습니다.",
  });
  found.push({
    id:"release:2026-08-21-bulk-access-save",
    createdAt:"2026-08-21T23:45:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"권한 관리에서 여러 사용자의 추가·권한·접속 상태 변경을 상단에서 한 번에 저장하거나 전체 취소할 수 있도록 개선했습니다.",
  });
  found.push({
    id:"release:2026-08-21-access-delete",
    createdAt:"2026-08-21T23:55:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"권한 관리에 사용자 삭제를 추가했습니다. 삭제 예정 상태를 취소할 수 있고, 다른 권한 변경과 함께 상단에서 한 번에 저장됩니다.",
  });
  found.push({
    id:"release:2026-08-21-departure-month-fix",
    createdAt:"2026-08-21T23:59:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"퇴사월을 해당 월부터 미재직으로 판정하도록 수정했습니다. 기존 퇴사월은 한 달 뒤로 한 번만 보정하며, 마지막 재직월의 누락 급여도 직전 급여로 이어집니다.",
  });
  found.push({
    id:"release:2026-08-21-phase-kind-expense-ux",
    createdAt:"2026-08-21T23:59:30+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 현금·현물·미참여 구분을 연차별로 분리하고, 과제기간 밖 참여율 중복 합산을 제거했습니다. 사업비 입력·인건비 집행률과 상단 고정 요약도 개선했습니다.",
  });
  found.push({
    id:"release:2026-08-21-sticky-table-save-ux",
    createdAt:"2026-08-21T23:59:45+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"월별 표 머리글과 과제별 고정 요약을 정리하고, 과제 화면 저장 버튼을 요약 안으로 옮겼습니다. 참여율을 누르면 과제별 현금·현물 구성을 확인할 수 있습니다.",
  });
  found.push({
    id:"release:2026-08-24-overlay-priority-fix",
    createdAt:"2026-08-24T18:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"모든 정보 수정 팝업과 History·알림 창의 표시 우선순위를 통일해 상단 고정 영역과 겹치지 않도록 개선했습니다.",
  });
  found.push({
    id:"release:2026-09-02-real-sticky-table-head",
    createdAt:"2026-09-02T13:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 인건비·사업비의 복제 머리글을 제거하고 실제 표 머리글을 고정해 창 크기·확대·모바일·가로 이동에서도 열이 정확히 맞도록 개선했습니다.",
  });
  found.push({
    id:"release:2026-09-10-monthly-funding-kind",
    createdAt:"2026-09-10T18:00:00+09:00",
    level:"업데이트",
    title:"Binder 기능 업데이트",
    detail:"과제별 인건비 구분에 MIX를 추가했습니다. 같은 직원이 한 연차 안에서 월마다 현금 또는 현물을 선택할 수 있으며 월별·연차별 합계와 사업비 집행률에 즉시 반영됩니다.",
  });
 return found;
}

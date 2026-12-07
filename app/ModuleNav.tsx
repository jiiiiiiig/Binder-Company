"use client";
import { useEffect } from "react";
import { getFinanceAccess } from "./finance/store";
import BrandMark from './ui/BrandMark';
import { useScopedState } from './ui/useScopedState';
import { APP_VERSION } from './updates/releases';
import { useAccessOwner } from "./useAccessOwner";
export default function ModuleNav({ active, email, hrAllowed = true, financeAllowed, settingsAllowed, onNavigate }: {
    active: "hr" | "finance" | "settings";
    email: string;
    hrAllowed?: boolean;
    financeAllowed?: boolean;
    /** Navigation visibility only; /settings independently verifies server ownership. */
    settingsAllowed?: boolean;
    onNavigate?: (href: string) => void;
}) {
    const owner=useAccessOwner(email);
    const [fetchedAllowed, setAllowed] = useScopedState(JSON.stringify([email,financeAllowed,owner]),()=>false);
    const allowed=financeAllowed??(owner||fetchedAllowed);
    useEffect(() => {
        let live = true;
        if (financeAllowed !== undefined) {
            return;
        }
        if (owner) {
            return;
        }
        void getFinanceAccess().then(role => { if (live)
            setAllowed(!!role); }).catch(() => { if (live)
            setAllowed(false); });
        return () => { live = false; };
    }, [email, financeAllowed, owner,setAllowed]);
    const link = (href: string, label: string, selected: boolean,extraClass='') => <a href={href} aria-current={selected ? "page" : undefined} className={`${selected ? "active" : ""} ${extraClass}`.trim()} onClick={event => { if (onNavigate) {
        event.preventDefault();
        onNavigate(href);
    } }}>{label}</a>;
    return <nav className="binder-modules" aria-label="BINDER 업무 선택"><div className="binder-nav-brand" aria-hidden="true"><BrandMark/>BINDER</div><div className="binder-area-switcher" role="group" aria-label="업무 영역 전환"><span className="binder-area-caption">업무 영역 전환</span><div className="binder-area-actions">{hrAllowed && link("/", "HR·과제관리", active === "hr",'binder-area-button')}{allowed && link("/finance", "매출·매입관리", active === "finance",'binder-area-button')}</div></div><div className="binder-global-tools">{(settingsAllowed??owner)&&link('/settings','전체 설정',active==='settings','binder-global-settings')}{link('/updates',`v${APP_VERSION} · 패치노트`,false,'binder-version')}</div></nav>;
}

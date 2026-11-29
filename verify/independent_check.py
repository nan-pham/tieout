#!/usr/bin/env python3
"""
Independent recalculation for the RelayCloud monthly billing review (any review month).

Written separately from the TypeScript engine (different language, different code path,
plain csv + Decimal, contract PDFs read with `pdftotext -layout`). Its output,
public/verify/expected.json (October 2026), is committed to the repo; `npm test` fails if the
app's engine disagrees with it by even one cent.

The review month and close cutoff come from <package_folder>/review_inputs/review_config.json,
or from --month / --cutoff (which take precedence).

Run (developer only; judges and accountants never need Python):
    python3 verify/independent_check.py <package_folder> > public/verify/expected.json
    python3 verify/independent_check.py <november_folder> > public/verify/expected-2026-11.json
The app looks for public/verify/expected-<YYYY-MM>.json for the month it is reviewing, then
expected.json, and shows "ties out" only when every value agrees.
"""
import csv, json, re, subprocess, sys
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

import argparse

ap = argparse.ArgumentParser(description="Independent recalculation of one review month.")
ap.add_argument("package", help="package folder (same layout as the contestant files)")
ap.add_argument("--month", help="review month YYYY-MM (default: review_inputs/review_config.json)")
ap.add_argument("--cutoff", help="close cutoff, ISO with offset (default: review_inputs/review_config.json)")
args = ap.parse_args()
PKG = Path(args.package)
_cfg_path = PKG / "review_inputs" / "review_config.json"
_cfg = json.loads(_cfg_path.read_text(encoding="utf-8")) if _cfg_path.exists() else {}
REVIEW_MONTH = args.month or _cfg.get("reviewMonth")
_cutoff = args.cutoff or _cfg.get("closeCutoff")
if not REVIEW_MONTH or not _cutoff:
    sys.exit("review month and close cutoff are required: add review_inputs/review_config.json or pass --month and --cutoff")
_y, _m = (int(x) for x in REVIEW_MONTH.split("-"))
M_START = date(_y, _m, 1)                                    # review month [start, end)
M_END = date(_y + (_m == 12), _m % 12 + 1, 1)
GL_PERIOD = M_START.strftime("%b %Y")                        # NetSuite posting period label, e.g. "Oct 2026"
CUTOFF = datetime.fromisoformat(_cutoff)
DAYS_IN_YEAR = 365


def rd(path):
    with open(PKG / path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def cents(x):  # Decimal dollars -> int cents, half up
    return int((Decimal(x) * 100).quantize(Decimal("1"), ROUND_HALF_UP))


def dollars_str_to_cents(s):
    return cents(Decimal(s or "0"))


def half_up_int(x: Decimal) -> int:
    return int(x.quantize(Decimal("1"), ROUND_HALF_UP))


def d(s):
    return date.fromisoformat(s[:10])


# ---------------------------------------------------------------- contracts (PDF text)
def pdf_text(p):
    return subprocess.run(["pdftotext", "-layout", str(p), "-"], capture_output=True, text=True, check=True).stdout


def parse_date(s):
    return datetime.strptime(s.strip(), "%B %d, %Y").date()


register = rd("contract_register.csv")
orders, amends = {}, {}
for r in register:
    t = pdf_text(PKG / "contracts" / r["document_filename"])
    if r["document_type"] == "order_form":
        m = re.search(r"SERVICE START.*?\n\s*\n\s*(\w+ \d+, \d{4})\s+(\w+ \d+, \d{4})\s+(Annual|Monthly) in advance", t, re.S)
        fee = re.search(r"RelayCloud Platform\s+.+?\$([\d,]+\.\d\d) / (year|month)", t)
        wr = re.search(r"\$([\d.]+) / excess run\s*\n\s*([\d,]+) included", t)
        orders[r["contract_id"]] = dict(
            doc=r["document_id"], sf=r["salesforce_account_id"], start=parse_date(m[1]),
            end_incl=parse_date(m[2]), freq=m[3].lower(),
            fee=Decimal(fee[1].replace(",", "")), fee_unit=fee[2],
            rate=Decimal(wr[1]), allowance=int(wr[2].replace(",", "")))
    else:
        eff = d(r["effective_from"])
        a = dict(doc=r["document_id"], effective=eff, loaded=r["billing_loaded_at"], signed=r["signed_at"])
        m = re.search(r"Included workflow runs\s+([\d,]+) / calendar month\s+([\d,]+) / calendar month", t)
        if m:
            a["allowance"] = (int(m[1].replace(",", "")), int(m[2].replace(",", "")))
        m = re.search(r"Annual platform rate\s+\$([\d,.]+) / year\s+\$([\d,.]+) / year", t)
        if m:
            a["annual"] = (Decimal(m[1].replace(",", "")), Decimal(m[2].replace(",", "")))
        m = re.search(r"Monthly platform invoice\s+\$([\d,.]+) / month\s+\$([\d,.]+) from (\w+) (\d+)", t)
        if m:
            a["monthly_invoice"] = (Decimal(m[2].replace(",", "")), m[3], int(m[4]))
        m = re.search(r"(\w+) upgrade catch-up\s+.+?\$([\d,.]+) additional", t)
        if m:
            a["catchup"] = (m[1], Decimal(m[2].replace(",", "")))
        amends[r["contract_id"]] = a

# ---------------------------------------------------------------- customers & mapping
sf = rd("salesforce_accounts.csv")
by_sf = {a["AccountId"]: a for a in sf}
contract_by_sf = {o["sf"]: (cid, o) for cid, o in orders.items()}
mapping = rd("product_account_mapping.csv")
# mapping rows are date intervals: effective_to is exclusive, blank = no known end
windows = [(m["product_account_id"], m["salesforce_account_id"], d(m["effective_from"]),
            d(m["effective_to"]) if m["effective_to"] else None) for m in mapping]
unverified = [m["product_account_id"] for m in mapping if not m["salesforce_account_id"]]

# ---------------------------------------------------------------- usage
raw = rd("product_usage.csv")
seen, usage, dupes = {}, [], 0
for r in raw:
    key = r["record_id"]
    if key in seen:
        assert seen[key] == r, "conflicting duplicate"
        dupes += 1
        continue
    seen[key] = r
    if r["record_status"] == "active":
        usage.append(r)
replaced = {r["replaces_record_id"] for r in usage if r["replaces_record_id"]}
usage = [r for r in usage if r["record_id"] not in replaced]
usage = [r for r in usage if datetime.fromisoformat(r["ingested_at"]) <= CUTOFF]

batch_mismatch = 0
per_day = defaultdict(lambda: [0, 0])
for r in usage:
    per_day[r["service_date"]][0] += 1
    per_day[r["service_date"]][1] += int(r["units"])
for b in rd("usage_batch_controls.csv"):
    if per_day[b["service_date"]] != [int(b["distinct_active_record_count"]), int(b["active_units_total"])]:
        batch_mismatch += 1


def owned_units(owner, start, end, pa=None):
    """Units attributed to an owner ("" = unverified) by each record's own service date and the mapping window."""
    total = 0
    for r in usage:
        day = d(r["service_date"])
        if not (start <= day < end) or (pa and r["product_account_id"] != pa):
            continue
        if any(p == r["product_account_id"] and o == owner and f <= day and (t is None or day < t) for p, o, f, t in windows):
            total += int(r["units"])
    return total


def allowance_for_month(cid, o, start, end):
    """Weight each allowance by applicable calendar days in the month, round once half up."""
    days_in_month = (end - start).days
    am = amends.get(cid)
    num = Decimal(0)
    day = start
    while day < end:
        if o["start"] <= day <= o["end_incl"]:
            allow = o["allowance"]
            if am and "allowance" in am and day >= am["effective"]:
                allow = am["allowance"][1]
            num += allow
        day += timedelta(days=1)
    return half_up_int(num / days_in_month)


# ---------------------------------------------------------------- stripe
inv = {i["id"]: i for i in rd("stripe_invoices.csv")}
lines = rd("stripe_invoice_lines.csv")
for l in lines:
    l["inv"] = inv[l["invoice_id"]]
lines = [l for l in lines if datetime.fromisoformat(l["inv"]["finalized_at"]) <= CUTOFF]
cn = {c["id"]: c for c in rd("stripe_credit_notes.csv")}
cnl = rd("stripe_credit_note_lines.csv")
line_by_id = {l["id"]: l for l in lines}

# approvals register (reviewer-maintained input, cites the message)
approvals = rd("review_inputs/approvals.csv") if (PKG / "review_inputs/approvals.csv").exists() else []

# ---------------------------------------------------------------- GL
gl = rd("netsuite_gl_detail.csv")
for g in gl:
    g["net"] = dollars_str_to_cents(g["Debit"]) - dollars_str_to_cents(g["Credit"])
ob = {(o["Customer Internal ID"], o["Account Number"]): dollars_str_to_cents(o["Debit Balance"]) - dollars_str_to_cents(o["Credit Balance"])
      for o in rd("netsuite_opening_balances.csv")}


def gl_sum(ns, acct, period=GL_PERIOD, memo=None, ttype=None):
    return sum(g["net"] for g in gl if g["Customer Internal ID"] == ns and g["Account Number"] == acct
               and g["Posting Period"] == period and (memo is None or memo in g["Memo"]) and (ttype is None or g["Transaction Type"] == ttype))


def recog(annual: Decimal, days: int) -> int:
    return cents(annual * days / DAYS_IN_YEAR)


# ---------------------------------------------------------------- per customer
out_customers = {}
tot = defaultdict(int)
for _k in ("underbilled_cents", "overbilled_cents", "usage_revenue_adj_cents", "platform_revenue_adj_cents", "contract_asset_reclass_cents"):
    tot[_k] = 0   # always reported, even when nothing is under/overbilled
jes = []
for a in sf:
    ns, stripe = a["NetSuiteCustomerInternalId__c"], a["StripeCustomerId__c"]
    cid, o = contract_by_sf[a["AccountId"]]
    am = amends.get(cid)
    # verified product accounts whose mapping window overlaps the month
    pas = {p for p, o, f, t in windows if o == a["AccountId"] and f < M_END and (t is None or t > M_START)}

    # usage
    units = owned_units(a["AccountId"], M_START, M_END)
    allow = allowance_for_month(cid, o, M_START, M_END)
    billable = max(0, units - allow)
    expected = cents(Decimal(billable) * o["rate"])
    approved = sum(dollars_str_to_cents(x["amount_usd"]) for x in approvals
                   if x["netsuite_customer_id"] == ns and x["status"] == "approved" and x["component"] == "usage"
                   and x["service_month"] == REVIEW_MONTH)
    expected_net = expected - approved
    ulines = [l for l in lines if l["inv"]["customer_id"] == stripe and l["product_id"] == "prod_workflow_run"
              and M_START <= d(l["period_start"]) < M_END]
    billed = sum(int(l["amount"]) - int(l["discount_amount"] or 0) for l in ulines)
    credited = sum(int(x["amount"]) for x in cnl if cn[x["credit_note_id"]]["status"] == "issued"
                   and x["invoice_line_item_id"] in {l["id"] for l in ulines}
                   and datetime.fromisoformat(cn[x["credit_note_id"]]["created"]) <= CUTOFF)
    actual_net = billed - credited
    accrual = -gl_sum(ns, "4010")
    usage_billing_diff = expected_net - actual_net         # + = underbilled
    usage_rev_adj = expected_net - accrual                 # + = increase review-month usage revenue
    if not pas:   # no verified product account: usage is unknown, not zero -> no supported correction
        usage_billing_diff = usage_rev_adj = 0

    # platform billing: expected invoices whose period overlaps the month, issued by cutoff
    exp_inv = []
    if o["freq"] == "annual":
        exp_inv.append((o["start"], o["start"].replace(year=o["start"].year + 1), cents(o["fee"])))
    else:
        k = o["start"]
        while k < M_END:
            nxt = (k.replace(day=1) + timedelta(days=32)).replace(day=o["start"].day)
            amt = o["fee"]
            if am and "monthly_invoice" in am:
                mi = am["monthly_invoice"]
                from_d = datetime.strptime(f"{mi[1]} {mi[2]} {am['effective'].year}", "%b %d %Y").date()
                if from_d < am["effective"]:
                    from_d = from_d.replace(year=from_d.year + 1)
                if k >= from_d:
                    amt = mi[0]
            if nxt > M_START:
                exp_inv.append((k, nxt, cents(amt)))
            k = nxt
    plat_lines = [l for l in lines if l["inv"]["customer_id"] == stripe and l["product_id"] == "prod_platform"]
    inv_cmp = []
    for ps, pe, amt in exp_inv:
        act = sum(int(l["amount"]) - int(l["discount_amount"] or 0) for l in plat_lines
                  if d(l["period_start"]) == ps and d(l["period_end"]) == pe)
        inv_cmp.append(dict(period_start=ps.isoformat(), period_end=pe.isoformat(), expected_cents=amt, actual_cents=act))
    extra_charges = 0
    if am and "catchup" in am:
        cm = datetime.strptime(am["catchup"][0], "%B").month
        cy = am["effective"].year + (cm < am["effective"].month)
        if (cy, cm) == (M_START.year, M_START.month):
            extra_charges = cents(am["catchup"][1])
    plat_billing_diff = sum(x["expected_cents"] - x["actual_cents"] for x in inv_cmp) + extra_charges

    # platform revenue (days/365), base + upgrade increment
    service_days = sum(1 for i in range((M_END - M_START).days)
                       if o["start"] <= M_START + timedelta(days=i) <= o["end_incl"])
    annual = o["fee"] if o["fee_unit"] == "year" else o["fee"] * 12
    rev_expected = recog(annual, service_days)
    if am and "annual" in am:
        inc_days = sum(1 for i in range((M_END - M_START).days)
                       if M_START + timedelta(days=i) >= am["effective"])
        rev_expected += recog(am["annual"][1] - am["annual"][0], inc_days)
    rev_booked = -gl_sum(ns, "4000")
    plat_rev_adj = rev_expected - rev_booked

    # contract asset: customer-level net of 2200 + 1160 after correction; reclass only incremental
    pos = sum(ob.get((ns, x), 0) for x in ("2200", "1160")) + gl_sum(ns, "2200") + gl_sum(ns, "1160")
    pos_after = pos + plat_rev_adj
    req_1160 = max(0, pos_after)
    booked_1160 = ob.get((ns, "1160"), 0) + gl_sum(ns, "1160")
    reclass = req_1160 - booked_1160

    # proposed review-month JE lines
    je = []
    if usage_rev_adj > 0:
        je += [("1150", usage_rev_adj, 0), ("4010", 0, usage_rev_adj)]
    elif usage_rev_adj < 0:
        je += [("4010", -usage_rev_adj, 0), ("1150", 0, -usage_rev_adj)]
    if plat_rev_adj:
        je += [("2200", plat_rev_adj, 0), ("4000", 0, plat_rev_adj)] if plat_rev_adj > 0 else [("4000", -plat_rev_adj, 0), ("2200", 0, -plat_rev_adj)]
    if reclass:
        je += [("1160", reclass, 0), ("2200", 0, reclass)] if reclass > 0 else [("2200", -reclass, 0), ("1160", 0, -reclass)]
    if je:
        jes.append(dict(customer=ns, lines=[dict(account=x, debit_cents=dr, credit_cents=cr) for x, dr, cr in je]))

    for k, v in (("usage_billing", usage_billing_diff), ("platform_billing", plat_billing_diff)):
        if v > 0:
            tot["underbilled_cents"] += v
        elif v < 0:
            tot["overbilled_cents"] += -v
    tot["usage_revenue_adj_cents"] += usage_rev_adj
    tot["platform_revenue_adj_cents"] += plat_rev_adj
    tot["contract_asset_reclass_cents"] += reclass
    tot["expected_usage_net_cents"] += expected_net
    tot["actual_usage_net_cents"] += actual_net
    tot["expected_platform_revenue_cents"] += rev_expected

    out_customers[ns] = dict(
        name=a["AccountName"],
        usage=dict(units=units, allowance=allow, billable_units=billable, expected_cents=expected,
                   approved_adjustment_cents=approved, expected_net_cents=expected_net, billed_cents=billed,
                   credited_cents=credited, actual_net_cents=actual_net, accrual_booked_cents=accrual,
                   billing_diff_cents=usage_billing_diff, revenue_adj_cents=usage_rev_adj),
        platform=dict(invoices=inv_cmp, additional_charges_cents=extra_charges, billing_diff_cents=plat_billing_diff,
                      revenue_expected_cents=rev_expected, revenue_booked_cents=rev_booked, revenue_adj_cents=plat_rev_adj,
                      contract_asset_reclass_cents=reclass))

# ---------------------------------------------------------------- unverified usage scenarios
uv = {}
for pa in unverified:
    units = owned_units("", M_START, M_END, pa)
    scen = {}
    for a in sf:
        ns = a["NetSuiteCustomerInternalId__c"]
        cid, o = contract_by_sf[a["AccountId"]]
        c = out_customers[ns]["usage"]
        new_billable = max(0, c["units"] + units - c["allowance"])
        scen[ns] = cents(Decimal(new_billable) * o["rate"]) - c["expected_cents"]
    uv[pa] = dict(units=units, scenario_min_cents=min(scen.values()), scenario_max_cents=max(scen.values()),
                  scenario_by_customer_cents=scen)

print(json.dumps(dict(
    period=REVIEW_MONTH,
    usage_controls=dict(raw_rows=len(raw), unique_records=len(seen), duplicates_excluded=dupes, batch_mismatches=batch_mismatch),
    customers=out_customers,
    unverified=uv,
    totals=dict(tot),
    journal_entries=jes,
), indent=1, sort_keys=True))

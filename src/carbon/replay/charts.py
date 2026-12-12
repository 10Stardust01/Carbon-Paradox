"""Generate a standalone SVG from the benchmark CSV with no rendering dependencies."""
import csv
from pathlib import Path

ROOT = Path("docs/experiments/round1")
POLICIES = ("EDF","point","adjusted","guarded","oracle")


def draw():
    with (ROOT/"summary.csv").open(encoding="utf8") as stream:
        rows = {(r["scenario"],r["policy"]):r for r in csv.DictReader(stream)}
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 940" role="img">',
             '<title>GB replay across five policies. Modeled savings, harmful plans and waiting time.</title>',
             '<rect width="1100" height="940" fill="#f7f7f2"/>',
             '<g font-family="Arial, sans-serif" fill="#152d37">']

    def label(x,y,value,size=16,weight=400):
        parts.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}">{value}</text>')

    label(34,47,"Scheduling trade-offs across 127 GB forecast vintages",29,700)
    label(34,78,"November 2026   /   Synthetic workloads   /   10 g per changed reservation in the base case")
    columns = [("saved_g","Net savings · g CO₂","#00786a"),("harm","Harmful plans","#ad482d"),
               ("wait_min","Mean wait · min","#485393")]
    for col,(key,title,color) in enumerate(columns):
        x = 175+col*305
        label(x,126,title,18,700)
        values = [float(rows["full",p][key]) for p in POLICIES]
        for i,(p,value) in enumerate(zip(POLICIES,values)):
            y = 151+i*39
            if not col:
                label(34,y+15,p,17)
            width = 190*value/max(values)
            parts.append(f'<rect x="{x}" y="{y}" width="{width}" height="18" fill="{color}"/>')
            label(x+width+9,y+15,f"{value:g}" if key=="harm" else f"{value:,.1f}")
    label(34,390,"Sensitivity of net savings relative to immediate EDF",23,700)
    label(34,420,"Percent of baseline grams saved   /   Blue-green indicates savings   /   Rust indicates an increase")
    names = dict(full="Base case",four="4 jobs",dual="2 cores",tight="Tighter deadlines",
                 wide="Both deadlines at 6 h",half_error="Half residuals",double_error="Double residuals",
                 free="No change cost",costly="40 g change cost",margin5="5 g tail threshold",
                 margin20="20 g tail threshold",eight="8 jobs · 2 cores",sixteen="16 jobs · 4 cores")
    for j,p in enumerate(POLICIES[1:]):
        x = 300+190*j
        label(x+38,459,p,17,700)
        for i,(scenario,title) in enumerate(names.items()):
            y = 471+34*i
            if j==0:
                label(34,y+21,title)
            value = float(rows[scenario,p]["savings_pct"])
            color = "#168876" if value>=0 else "#cb4726"
            opacity = min(.52,abs(value)/8)+.055
            parts.append(f'<rect x="{x}" y="{y}" width="186" height="31" fill="{color}" opacity="{opacity}"/>')
            label(x+44,y+21,f"{value:.2f}%")
    parts.append("</g></svg>")
    (ROOT/"comparison.svg").write_text("\n".join(parts),encoding="utf8")


if __name__ == "__main__":
    draw()

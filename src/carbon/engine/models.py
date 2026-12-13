"""Pure immutable planner boundary. Time is integer UTC epoch milliseconds."""
from dataclasses import dataclass
from typing import Literal

Policy = Literal['earliest', 'forecast_minimum', 'guarded']

@dataclass(frozen=True, slots=True)
class Job:
    job_id: str
    workflow_id: str
    release_ms: int
    deadline_ms: int
    allowed_mode_ids: tuple[str, ...]
    parent_ids: tuple[str, ...] = ()
    priority: str = 'standard'
    committed: bool = False
    version: int = 1

@dataclass(frozen=True, slots=True)
class Worker:
    worker_id: str
    zone: str
    cores: int
    memory_mib: int
    online: bool = True
    mode_ids: tuple[str, ...] = ()

@dataclass(frozen=True, slots=True)
class Profile:
    worker_id: str
    mode_id: str
    version: str
    duration_ms: int  # includes launch, transfer and output validation bounds
    cores: int
    memory_mib: int
    energy_kwh: float | None = None
    # Controller must prefilter profiles for input identity/locality; empty means all.
    job_ids: tuple[str, ...] = ()
    # Optional explicit per-run energy bounds, in the same boundary as energy_kwh.
    energy_low_kwh: float | None = None
    energy_high_kwh: float | None = None

@dataclass(frozen=True, slots=True)
class Placement:
    job_id: str
    worker_id: str
    mode_id: str
    start_ms: int
    end_ms: int
    cores: int
    memory_mib: int
    profile_version: str

@dataclass(frozen=True, slots=True)
class CompletedParent:
    """Controller-attested validated output, not a future reservation."""
    job_id: str
    completed_ms: int
    output_sha256: str

@dataclass(frozen=True, slots=True)
class PlannerRequest:
    epoch_id: str
    op_version: int
    namespace: str
    now_ms: int
    zone: str
    jobs: tuple[Job, ...]
    workers: tuple[Worker, ...]
    profiles: tuple[Profile, ...]
    fixed_placements: tuple[Placement, ...] = ()
    prior_placements: tuple[Placement, ...] = ()
    policy: Policy = 'earliest'
    config_hash: str = ''
    schema_version: int = 1
    completed_parents: tuple[CompletedParent, ...] = ()

@dataclass(frozen=True, slots=True)
class Issue:
    code: str
    entity_id: str

@dataclass(frozen=True, slots=True)
class Verification:
    passed: bool
    issues: tuple[Issue, ...] = ()

@dataclass(frozen=True, slots=True)
class AdmissionBlocker:
    """Necessary condition or a scoped search observation; never a global feasibility claim."""
    code: str
    proof: str
    job_id: str
    worker_id: str | None = None
    required: int | None = None
    available: int | None = None
    unit: str | None = None
    blocking_ids: tuple[str, ...] = ()
    actions: tuple[str, ...] = ()
    phase: str = ''

@dataclass(frozen=True, slots=True)
class Admission:
    workflow_id: str
    status: Literal['admitted', 'unresolved']
    reason: str = ''
    task_ids: tuple[str, ...] = ()
    blockers: tuple[AdmissionBlocker, ...] = ()

@dataclass(frozen=True, slots=True)
class PlannerResponse:
    epoch_id: str
    op_version: int
    namespace: str
    policy: Policy
    admissions: tuple[Admission, ...]
    reference_plan: tuple[Placement, ...] | None
    selected_plan: tuple[Placement, ...] | None
    verification: Verification
    status: str
    literal_plan: tuple[Placement, ...] | None = None
    proposed_plan: tuple[Placement, ...] | None = None
    method: str = 'edf-insertion'
    optimal: bool = False
    schema_version: int = 1

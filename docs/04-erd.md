# 4. 데이터베이스 ERD

SQLite 기준의 테이블 설계다. 상태 값과 집계 규칙의 의미는 [업무 프로세스](02-process.md)를 따른다.

## 4.1 공통 규칙

| 항목 | 규칙 |
|---|---|
| 이름 | 테이블은 복수형 snake_case, 컬럼은 snake_case. 코드에서는 [AGENTS.md](../AGENTS.md) 7장의 식별자를 쓴다. |
| 기본키 | 모든 테이블에 `id INTEGER PRIMARY KEY` |
| 외래키 | `PRAGMA foreign_keys = ON`. 기본은 `ON DELETE RESTRICT` |
| 일시 | `TEXT`, UTC ISO 8601(`2027-03-02T05:30:00Z`). 화면에서 한국 시간으로 바꿔 보여준다. |
| 참·거짓 | `INTEGER` 0 또는 1 |
| 금액 | `INTEGER`, 원 단위 |
| 점수 | `REAL`. 집계는 십진 연산으로 한다([2.4 소수점 처리](02-process.md#소수점-처리)). |
| 선택값 | `TEXT`에 `CHECK (컬럼 IN (...))`를 건다. |
| 삭제 | 사용자와 업체는 지우지 않고 정지한다. 평가가 시작된 사업의 하위 데이터는 지우지 않는다. |

## 4.2 ERD

```mermaid
erDiagram
    users ||--o{ project_evaluators : "배정된다"
    projects ||--o{ project_evaluators : "위원을 둔다"
    projects ||--o{ criteria : "평가항목"
    criteria ||--o{ criteria : "하위 항목"
    projects ||--o{ grade_levels : "평가등급"
    projects ||--o{ project_vendors : "참가업체"
    vendors ||--o{ project_vendors : "참가한다"
    project_vendors ||--o{ proposals : "제안서"
    pledge_templates ||--o{ pledges : "양식"
    project_evaluators ||--o{ pledges : "서약한다"
    project_evaluators ||--o{ evaluations : "평가한다"
    project_vendors ||--o{ evaluations : "평가받는다"
    evaluations ||--o{ scores : "항목 점수"
    criteria ||--o{ scores : "대상 항목"
    grade_levels |o--o{ scores : "선택 등급"
    project_vendors ||--o{ quant_scores : "정량 점수"
    criteria ||--o{ quant_scores : "대상 항목"
    evaluations ||--o{ change_requests : "변경 요청"
    change_requests ||--o{ score_changes : "변경이력"
    projects ||--o{ price_formula_changes : "산식 변경 기록"
    projects ||--o{ result_versions : "확정 결과"
    result_versions ||--o{ result_items : "업체별 결과"
    project_vendors ||--o{ result_items : "결과 대상"
    users ||--o{ audit_logs : "행위 기록"

    users {
        INTEGER id PK
        TEXT login_id UK
        TEXT name
        TEXT role
        TEXT evaluator_type
        TEXT auth_provider
        TEXT external_id
    }
    vendors {
        INTEGER id PK
        TEXT name
        TEXT business_no UK
    }
    projects {
        INTEGER id PK
        TEXT code UK
        TEXT name
        TEXT status
        TEXT scoring_method
        TEXT trim_mode
        TEXT price_formula_json
    }
    price_formula_templates {
        INTEGER id PK
        TEXT name UK
        TEXT formula_json
        INTEGER is_builtin
    }
    price_formula_changes {
        INTEGER id PK
        INTEGER project_id FK
        TEXT reason
        TEXT changed_at
    }
    criteria {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER parent_id FK
        TEXT eval_type
        TEXT name
        REAL max_score
    }
    grade_levels {
        INTEGER id PK
        INTEGER project_id FK
        TEXT label
        REAL ratio
    }
    project_vendors {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER vendor_id FK
        INTEGER order_no
        INTEGER bid_price
        TEXT status
    }
    proposals {
        INTEGER id PK
        INTEGER project_vendor_id FK
        TEXT doc_type
        INTEGER evaluator_visible
        TEXT original_name
    }
    project_evaluators {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER user_id FK
        TEXT status
        TEXT submitted_at
    }
    pledge_templates {
        INTEGER id PK
        TEXT pledge_type
        INTEGER version
    }
    pledges {
        INTEGER id PK
        INTEGER project_evaluator_id FK
        INTEGER template_id FK
        INTEGER has_conflict
        TEXT signed_at
    }
    evaluations {
        INTEGER id PK
        INTEGER project_evaluator_id FK
        INTEGER project_vendor_id FK
        TEXT status
        TEXT submitted_at
    }
    scores {
        INTEGER id PK
        INTEGER evaluation_id FK
        INTEGER criterion_id FK
        INTEGER grade_level_id FK
        REAL score
    }
    quant_scores {
        INTEGER id PK
        INTEGER project_vendor_id FK
        INTEGER criterion_id FK
        REAL score
    }
    change_requests {
        INTEGER id PK
        INTEGER evaluation_id FK
        INTEGER requested_by FK
        INTEGER reviewed_by FK
        TEXT status
    }
    score_changes {
        INTEGER id PK
        INTEGER change_request_id FK
        INTEGER criterion_id FK
        REAL old_score
        REAL new_score
    }
    result_versions {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER version_no
        TEXT status
    }
    result_items {
        INTEGER id PK
        INTEGER result_version_id FK
        INTEGER project_vendor_id FK
        REAL total_score
        INTEGER rank
        INTEGER is_negotiation_eligible
    }
    audit_logs {
        INTEGER id PK
        INTEGER actor_id FK
        TEXT action
        TEXT created_at
    }
```

다이어그램에는 주요 컬럼만 넣었다. 전체 컬럼은 아래 표를 본다.

## 4.3 테이블 정의

표에서 "필수"는 `NOT NULL`을 뜻한다. `created_at`, `updated_at`은 모든 테이블에 공통이라 표에서 생략한 경우가 있다.

### 사용자와 업체

#### users — 사용자 계정

관리자와 평가위원의 계정이다. 평가위원 풀(A-12)이 곧 `role = 'EVALUATOR'`인 행이다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| login_id | TEXT | 필수, UNIQUE | 로그인 아이디 |
| password_hash | TEXT | | argon2id 해시. SSO 계정은 NULL |
| name | TEXT | 필수 | 성명 |
| role | TEXT | 필수, `ADMIN` / `EVALUATOR` | 역할 |
| evaluator_type | TEXT | `INTERNAL` / `EXTERNAL` | 내부·외부 구분. 평가위원만 값이 있다. |
| affiliation | TEXT | | 소속 |
| position | TEXT | | 직위 |
| phone | TEXT | | 연락처 |
| email | TEXT | | 이메일 |
| auth_provider | TEXT | 필수, `LOCAL` / `SSO`, 기본 `LOCAL` | 인증 방식 |
| external_id | TEXT | (auth_provider, external_id) UNIQUE | UWIN 사번 등 외부 시스템의 식별자. 연계 전에는 NULL |
| must_change_password | INTEGER | 필수, 기본 1 | 다음 로그인 때 비밀번호 변경 강제 |
| is_active | INTEGER | 필수, 기본 1 | 0이면 로그인 불가 |
| last_login_at | TEXT | | 마지막 로그인 |

`auth_provider`와 `external_id`가 UWIN·SSO 연계 지점이다. 연계 후에는 SSO로 받은 식별자를 `external_id`와 대조해 같은 `users` 행으로 로그인시키므로, 나머지 테이블은 바뀌지 않는다.

#### vendors — 업체

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| name | TEXT | 필수 | 상호 |
| business_no | TEXT | UNIQUE | 사업자등록번호 |
| ceo_name | TEXT | | 대표자 |
| contact_name | TEXT | | 담당자 |
| contact_phone | TEXT | | 담당자 연락처 |
| contact_email | TEXT | | 담당자 이메일 |

### 사업과 평가기준

#### projects — 평가사업

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| code | TEXT | 필수, UNIQUE | 사업번호 |
| name | TEXT | 필수 | 사업명 |
| department | TEXT | | 발주부서 |
| description | TEXT | | 사업 개요 |
| budget_amount | INTEGER | | 사업예산(원) |
| estimated_price | INTEGER | | 추정가격(원). 가격 산식에 쓴다. |
| eval_at | TEXT | | 평가 일시 |
| eval_place | TEXT | | 평가 장소 |
| status | TEXT | 필수, `DRAFT` / `OPEN` / `CONFIRMED`, 기본 `DRAFT` | 사업 상태 |
| total_score | REAL | 필수, 기본 100 | 사업 총점. 최하위 항목 배점 합계와 같아야 개시된다. |
| scoring_method | TEXT | 필수, `GRADE` / `DIRECT` | 정성평가 입력 방식 |
| comment_required | INTEGER | 필수, 기본 1 | 업체별 종합의견 필수 여부 |
| trim_mode | TEXT | 필수, `NONE` / `TOTAL` / `CRITERION` | 최고·최저점 제외 방식 |
| decimal_places | INTEGER | 필수, 0~4, 기본 2 | 소수점 자릿수 |
| rounding_mode | TEXT | 필수, `ROUND` / `FLOOR` / `CEIL` | 반올림 / 버림 / 올림 |
| tie_break_rule | TEXT | 필수, `TECH_SCORE` / `NONE` | 동점 기준 |
| negotiation_threshold_rate | REAL | 0~100, 기본 85 | 협상적격 기준(기술 배점 대비 %). NULL이면 전 업체 적격 |
| price_formula_json | TEXT | JSON | 관리자가 정의한 가격 산식의 사본. 방식(`FORMULA` / `MANUAL`), 이름, 설명, 보조 값, 구간, 범위 제한, 문법 버전을 담는다. 가격 항목이 없으면 NULL. 구조는 [가격 산식](05-price-formula.md) |
| opened_at | TEXT | | 평가 개시 시각 |
| created_by | INTEGER | 필수, FK users | 등록자 |

#### criteria — 평가항목

평가부문(상위)과 세부항목(하위)의 2단 구조다. 점수는 하위 항목이 없는 항목(최하위 항목)에만 매긴다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| parent_id | INTEGER | FK criteria | 상위 항목. 평가부문은 NULL |
| eval_type | TEXT | 필수, `QUAL` / `QUANT` / `PRICE` | 정성 / 정량 / 가격. 하위 항목은 상위와 같은 값 |
| name | TEXT | 필수 | 항목명 |
| description | TEXT | | 평가 착안사항 |
| max_score | REAL | 0 초과 | 배점. 하위 항목이 있으면 NULL(하위 합계로 계산) |
| sort_order | INTEGER | 필수 | 표시 순서 |

- 한 사업에 `PRICE` 최하위 항목은 1개 이하다.
- 사업이 `DRAFT`가 아니면 추가, 수정, 삭제를 거부한다.

#### grade_levels — 평가등급

`scoring_method = 'GRADE'`인 사업에서 쓴다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| label | TEXT | 필수, (project_id, label) UNIQUE | 등급명. 예: 수, 우, 미, 양, 가 |
| ratio | REAL | 필수, 0~100 | 배점 대비 비율(%) |
| sort_order | INTEGER | 필수 | 표시 순서(높은 등급부터) |

#### price_formula_templates — 가격 산식 보관함

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| name | TEXT | 필수, UNIQUE | 산식 이름 |
| formula_json | TEXT | 필수, JSON | `projects.price_formula_json`과 같은 구조 |
| is_builtin | INTEGER | 필수, 기본 0 | 기본 제공 산식. 수정·삭제할 수 없고 복사해서 쓴다. |
| created_by | INTEGER | FK users | 기본 제공 산식은 NULL |

사업은 보관함을 참조하지 않고 **복사**한다. 보관함의 산식을 고치거나 지워도 사업의 산식은 바뀌지 않는다.

#### price_formula_changes — 가격 산식 변경 기록

사업이 평가중(`OPEN`)일 때 가격 산식을 바꾸면 한 행을 남긴다. 준비 상태의 변경은 `audit_logs`에만 남는다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| reason | TEXT | 필수 | 변경 사유 |
| before_json | TEXT | JSON | 변경 전 산식 |
| after_json | TEXT | JSON | 변경 후 산식 |
| score_comparison_json | TEXT | JSON | 변경 시점에 입찰가격이 입력된 업체의 변경 전·후 가격점수. 없으면 NULL |
| changed_by | INTEGER | 필수, FK users | |
| changed_at | TEXT | 필수 | |

추가만 가능하다. 수정과 삭제는 트리거로 막는다.

### 참가업체와 제안서

#### project_vendors — 사업 참가업체

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| vendor_id | INTEGER | 필수, FK vendors, (project_id, vendor_id) UNIQUE | |
| order_no | INTEGER | 필수 | 평가 순서 |
| bid_price | INTEGER | | 입찰가격(원). 평가위원에게 내려보내지 않는다. |
| manual_price_score | REAL | | 가격 방식이 직접 입력(`MANUAL`)일 때 입력한 가격점수 |
| manual_price_basis | TEXT | | 직접 입력한 가격점수의 산정 근거. 직접 입력 방식이면 필수 |
| status | TEXT | 필수, `ACTIVE` / `EXCLUDED`, 기본 `ACTIVE` | 제외 여부 |
| exclude_reason | TEXT | | 제외 사유. `EXCLUDED`면 필수 |

#### proposals — 제안서 파일

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_vendor_id | INTEGER | 필수, FK project_vendors | |
| doc_type | TEXT | 필수, `PROPOSAL` / `SUMMARY` / `PRICE` / `ETC` | 제안서 / 요약서 / 가격제안서 / 기타 |
| evaluator_visible | INTEGER | 필수, 기본 1 | 평가위원 공개 여부. `PRICE`는 항상 0 |
| original_name | TEXT | 필수 | 올린 파일의 원래 이름 |
| stored_name | TEXT | 필수, UNIQUE | 서버에 저장한 이름(임의 문자열) |
| file_size | INTEGER | 필수 | 바이트 |
| mime_type | TEXT | 필수 | |
| sha256 | TEXT | 필수 | 파일 해시. 위변조 확인용 |
| uploaded_by | INTEGER | 필수, FK users | |
| uploaded_at | TEXT | 필수 | |

파일 본문은 DB에 넣지 않고 웹에서 직접 접근할 수 없는 폴더에 `stored_name`으로 저장한다. 내려받기는 권한을 검사하는 API를 거친다.

### 평가위원과 서약

#### project_evaluators — 사업별 평가위원 배정

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| user_id | INTEGER | 필수, FK users, (project_id, user_id) UNIQUE | `role = 'EVALUATOR'`인 사용자 |
| status | TEXT | 필수, `ACTIVE` / `EXCLUDED`, 기본 `ACTIVE` | 제외 여부 |
| exclude_reason | TEXT | | 제외 사유. `EXCLUDED`면 필수 |
| submitted_at | TEXT | | 처음 최종제출한 시각 |
| assigned_by | INTEGER | 필수, FK users | 배정한 관리자 |
| assigned_at | TEXT | 필수 | |

#### pledge_templates — 서약서 양식

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| pledge_type | TEXT | 필수, `SECURITY` / `CONFLICT` | 보안서약서 / 이해충돌 확인서 |
| version | INTEGER | 필수, (pledge_type, version) UNIQUE | 문안 버전 |
| title | TEXT | 필수 | 제목 |
| body | TEXT | 필수 | 문안 |
| is_active | INTEGER | 필수 | 현재 쓰는 버전 여부. 종류마다 1개만 1 |
| created_by | INTEGER | 필수, FK users | |

문안을 고치면 행을 수정하지 않고 새 버전을 추가한다. 이미 제출된 서약이 어떤 문안에 동의한 것인지 남기기 위해서다.

#### pledges — 제출된 서약

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_evaluator_id | INTEGER | 필수, FK project_evaluators | |
| template_id | INTEGER | 필수, FK pledge_templates | 동의한 문안 버전 |
| pledge_type | TEXT | 필수 | 양식의 종류를 복사해 둔 값 |
| signer_name | TEXT | 필수 | 입력한 성명 |
| has_conflict | INTEGER | | 이해충돌 해당 여부. `CONFLICT`만 값이 있다. |
| conflict_detail | TEXT | | 해당 있음일 때 내용 |
| signed_at | TEXT | 필수 | 제출 시각 |
| ip_address | TEXT | | 제출한 곳의 IP |
| voided_at | TEXT | | 관리자가 서약을 초기화한 시각. NULL이면 유효 |

위원 한 명에 종류별로 유효한 서약은 1건이다: `UNIQUE (project_evaluator_id, pledge_type) WHERE voided_at IS NULL`.

### 평가와 점수

#### evaluations — 평가

위원 1명이 업체 1곳에 대해 작성한 평가표 하나다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_evaluator_id | INTEGER | 필수, FK project_evaluators | 평가한 위원 |
| project_vendor_id | INTEGER | 필수, FK project_vendors, (project_evaluator_id, project_vendor_id) UNIQUE | 평가받은 업체 |
| status | TEXT | 필수, `DRAFT` / `SUBMITTED` / `REOPENED`, 기본 `DRAFT` | 평가 상태 |
| overall_comment | TEXT | | 종합의견 |
| saved_at | TEXT | | 마지막 임시저장 시각 |
| submitted_at | TEXT | | 마지막 제출 시각 |
| submit_count | INTEGER | 필수, 기본 0 | 제출 횟수. 2 이상이면 재평가가 있었다. |

#### scores — 정성평가 항목 점수

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| evaluation_id | INTEGER | 필수, FK evaluations | |
| criterion_id | INTEGER | 필수, FK criteria, (evaluation_id, criterion_id) UNIQUE | `QUAL` 최하위 항목 |
| grade_level_id | INTEGER | FK grade_levels | 고른 등급. 직접 입력 방식이면 NULL |
| score | REAL | 필수, 0 이상 배점 이하 | 항목 점수. 등급 방식이면 배점 × 비율로 서버가 계산해 넣는다. |
| comment | TEXT | | 항목별 의견 |
| updated_at | TEXT | 필수 | |

- 입력한 항목만 행이 있다. 최종제출 때 모든 `QUAL` 최하위 항목에 행이 있는지 검사한다.
- 평가가 `SUBMITTED`면 추가, 수정, 삭제를 거부한다.

#### quant_scores — 정량평가 점수

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_vendor_id | INTEGER | 필수, FK project_vendors | |
| criterion_id | INTEGER | 필수, FK criteria, (project_vendor_id, criterion_id) UNIQUE | `QUANT` 최하위 항목 |
| score | REAL | 필수, 0 이상 배점 이하 | |
| basis | TEXT | | 산정 근거 |
| entered_by | INTEGER | 필수, FK users | 입력한 관리자 |
| updated_at | TEXT | 필수 | |

사업이 `CONFIRMED`면 수정을 거부한다. 수정 내역은 `audit_logs`에 전후 값으로 남긴다.

### 변경 요청과 이력

#### change_requests — 재평가·점수 변경 요청

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| evaluation_id | INTEGER | 필수, FK evaluations | 대상 평가 |
| requested_by | INTEGER | 필수, FK users | 요청자(평가위원 본인 또는 관리자) |
| reason | TEXT | 필수 | 요청 사유 |
| status | TEXT | 필수, `REQUESTED` / `APPROVED` / `REJECTED` / `COMPLETED` | 요청 상태 |
| requested_at | TEXT | 필수 | |
| reviewed_by | INTEGER | FK users | 승인·반려한 관리자. 요청자와 달라야 한다. |
| review_comment | TEXT | | 검토 의견. 승인·반려 시 필수 |
| reviewed_at | TEXT | | |
| completed_at | TEXT | | 다시 제출한 시각 |

한 평가에 진행 중인 요청은 1건이다: `UNIQUE (evaluation_id) WHERE status IN ('REQUESTED', 'APPROVED')`.

#### score_changes — 점수 변경이력

재평가 후 다시 제출할 때, 승인 시점의 값과 달라진 것만 기록한다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| change_request_id | INTEGER | 필수, FK change_requests | 근거가 된 요청 |
| criterion_id | INTEGER | FK criteria | 바뀐 항목. 종합의견이 바뀐 것이면 NULL |
| old_score | REAL | | 변경 전 점수 |
| new_score | REAL | | 변경 후 점수 |
| old_grade_label | TEXT | | 변경 전 등급명 |
| new_grade_label | TEXT | | 변경 후 등급명 |
| old_comment | TEXT | | 변경 전 의견 |
| new_comment | TEXT | | 변경 후 의견 |
| changed_by | INTEGER | 필수, FK users | 변경한 평가위원 |
| changed_at | TEXT | 필수 | |

추가만 가능하다. 수정과 삭제는 트리거로 막는다([4.4](#44-db에서-강제하는-규칙)).

### 결과

#### result_versions — 확정 결과 버전

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| version_no | INTEGER | 필수, (project_id, version_no) UNIQUE | 1부터 차례로 |
| status | TEXT | 필수, `CONFIRMED` / `CANCELLED` | |
| settings_snapshot | TEXT | 필수, JSON | 확정 시점의 평가기준과 집계 설정 |
| evaluator_count | INTEGER | 필수 | 집계에 들어간 위원 수 |
| confirmed_by | INTEGER | 필수, FK users | |
| confirmed_at | TEXT | 필수 | |
| cancelled_by | INTEGER | FK users | |
| cancelled_at | TEXT | | |
| cancel_reason | TEXT | | 취소 사유. `CANCELLED`면 필수 |

한 사업에 유효한 확정은 1건이다: `UNIQUE (project_id) WHERE status = 'CONFIRMED'`.

#### result_items — 업체별 확정 결과

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| result_version_id | INTEGER | 필수, FK result_versions | |
| project_vendor_id | INTEGER | 필수, FK project_vendors, (result_version_id, project_vendor_id) UNIQUE | |
| qual_score | REAL | 필수 | 정성점수 |
| quant_score | REAL | 필수 | 정량점수 |
| tech_score | REAL | 필수 | 기술점수(정성 + 정량) |
| price_score | REAL | 필수 | 가격점수 |
| total_score | REAL | 필수 | 종합점수 |
| rank | INTEGER | 필수 | 순위 |
| is_negotiation_eligible | INTEGER | 필수 | 협상적격 여부 |
| negotiation_rank | INTEGER | | 협상순위. 부적격이면 NULL |
| adjust_note | TEXT | | 순위나 적격 여부를 관리자가 지정한 경우의 사유 |
| detail_json | TEXT | 필수, JSON | 위원별 합계, 제외 표시, 항목별 평균, 가격점수 계산 과정. 집계표와 보고서 출력용 |
| negotiation_status | TEXT | `WAITING` / `IN_PROGRESS` / `AGREED` / `FAILED` | 협상 진행 상태. 부적격이면 NULL |
| negotiation_note | TEXT | | 협상 비고 |

확정 후에는 `negotiation_status`와 `negotiation_note`만 바꿀 수 있다. 나머지 컬럼은 수정을 거부한다.

### 기록

#### audit_logs — 접속·변경 기록

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| actor_id | INTEGER | FK users | 행위자. 로그인 실패처럼 알 수 없으면 NULL |
| actor_name | TEXT | | 당시 성명 또는 입력한 아이디 |
| action | TEXT | 필수 | 행위 코드. 예: `LOGIN`, `PROPOSAL_DOWNLOAD`, `EVALUATION_SUBMIT`, `RESULT_CONFIRM` |
| project_id | INTEGER | FK projects | 관련 사업 |
| entity_type | TEXT | | 대상 테이블 |
| entity_id | INTEGER | | 대상 행 |
| before_json | TEXT | JSON | 변경 전 값 |
| after_json | TEXT | JSON | 변경 후 값 |
| ip_address | TEXT | | |
| user_agent | TEXT | | |
| created_at | TEXT | 필수 | |

기록 대상 행위는 [업무 프로세스 2.7](02-process.md#27-기록으로-남기는-행위)에 있다. 추가만 가능하다.

## 4.4 DB에서 강제하는 규칙

API에서 검사하는 것과 별개로, 아래는 DB 제약으로도 막는다.

| 규칙 | 방법 |
|---|---|
| 변경이력과 접속·변경 기록은 수정·삭제 불가 | `score_changes`, `price_formula_changes`, `audit_logs`에 `BEFORE UPDATE`, `BEFORE DELETE` 트리거를 두고 `RAISE(ABORT, ...)` |
| 확정된 사업의 가격 산식 수정 불가 | `projects`의 `BEFORE UPDATE OF price_formula_json` 트리거에서 `OLD.status = 'CONFIRMED'`면 `RAISE(ABORT, ...)` |
| 제출된 평가의 점수는 수정 불가 | `scores`의 `BEFORE INSERT / UPDATE / DELETE` 트리거에서 `evaluations.status = 'SUBMITTED'`면 `RAISE(ABORT, ...)` |
| 평가 개시 후 평가기준 수정 불가 | `criteria`, `grade_levels`의 트리거에서 `projects.status <> 'DRAFT'`면 `RAISE(ABORT, ...)` |
| 확정 결과의 점수·순위 수정 불가 | `result_items`의 `BEFORE UPDATE OF` 트리거로 협상 진행 컬럼 외의 변경을 막는다. |
| 평가 하나에 진행 중인 변경 요청 1건 | 부분 UNIQUE 인덱스 |
| 사업 하나에 유효한 확정 1건 | 부분 UNIQUE 인덱스 |
| 위원 한 명에 종류별 유효 서약 1건 | 부분 UNIQUE 인덱스 |
| 점수 범위, 선택값 | `CHECK` 제약. 배점 이하 여부는 다른 테이블을 봐야 하므로 API에서 검사한다. |

최종제출, 재평가 후 다시 제출, 결과 확정은 여러 테이블을 함께 바꾸므로 각각 하나의 트랜잭션으로 처리한다.

## 4.5 인덱스

외래키 컬럼에는 모두 인덱스를 둔다. UNIQUE 제약으로 이미 생기는 것 외에 아래를 추가한다.

| 테이블 | 컬럼 | 용도 |
|---|---|---|
| criteria | (project_id, parent_id, sort_order) | 평가항목 트리 조회 |
| project_vendors | (project_id, order_no) | 평가 순서대로 조회 |
| evaluations | (project_vendor_id, status) | 업체별 집계, 진행현황 |
| change_requests | (status, requested_at) | 승인 대기 목록 |
| audit_logs | (project_id, created_at), (actor_id, created_at), (action, created_at) | 기록 조회 필터 |

## 4.6 설계 메모

- **집계 결과는 확정 전에는 저장하지 않는다.** 화면을 열 때마다 제출된 평가로 계산한다. 저장해 두면 점수가 바뀔 때마다 다시 맞춰야 하고, 어긋날 위험이 생긴다. 확정할 때만 `result_versions`, `result_items`에 저장한다.
- **"미시작" 상태는 행이 없는 것으로 표현한다.** `evaluations` 행은 평가위원이 그 업체에 처음 입력할 때 만든다.
- **업체는 마스터(`vendors`)와 참가(`project_vendors`)로 나눈다.** 같은 업체가 여러 사업에 참가해도 기본정보를 한 번만 관리한다.
- **로그인 세션 저장 방식은 3단계 구현 때 정한다.** 이 ERD에는 넣지 않았다.

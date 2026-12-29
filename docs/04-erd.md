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
| 삭제 | 사용자는 지우지 않고 정지하고, 부서는 지우지 않고 사용을 중지한다. 업체는 지우지 않는다. 평가가 시작된 사업과 그 하위 데이터는 지우지 않는다. 개시를 취소할 때 내용이 빈 평가표를 지우는 것과, 평가를 초기화할 때 그 위원의 점수를 지우는 것(평가표 행은 남긴다)만 예외다. |

## 4.2 ERD

```mermaid
erDiagram
    departments |o--o{ users : "소속·관리 부서"
    departments ||--o{ projects : "발주부서"
    users ||--o{ project_evaluators : "배정된다"
    projects ||--o{ project_evaluators : "위원을 둔다"
    projects ||--o{ criteria : "평가항목"
    criteria ||--o{ criteria : "하위 항목"
    projects ||--o{ grade_levels : "평가등급"
    criteria ||--o{ criterion_grade_scores : "등급별 점수"
    grade_levels ||--o{ criterion_grade_scores : "대상 등급"
    projects ||--o{ project_vendors : "참가업체"
    vendors ||--o{ project_vendors : "참가한다"
    project_vendors ||--o{ proposals : "제안서"
    pledge_templates ||--o{ pledges : "양식"
    project_evaluators ||--o{ pledges : "서약한다"
    project_evaluators ||--o{ evaluator_mails : "안내 메일"
    project_evaluators ||--o{ evaluations : "평가한다"
    project_evaluators ||--o{ evaluation_resets : "평가 초기화 기록"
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

    departments {
        INTEGER id PK
        TEXT name UK
        INTEGER is_active
    }
    users {
        INTEGER id PK
        TEXT login_id UK
        TEXT name
        TEXT role
        TEXT evaluator_type
        INTEGER department_id FK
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
        INTEGER department_id FK
        TEXT status
        INTEGER is_published
        TEXT grade_input_mode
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
        TEXT scoring_method
    }
    grade_levels {
        INTEGER id PK
        INTEGER project_id FK
        TEXT label
        REAL ratio
    }
    criterion_grade_scores {
        INTEGER id PK
        INTEGER criterion_id FK
        INTEGER grade_level_id FK
        REAL score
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
        TEXT last_seen_at
    }
    evaluator_mails {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER project_evaluator_id FK
        TEXT to_email
        TEXT status
        TEXT sent_at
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
        TEXT reopen_snapshot
    }
    score_changes {
        INTEGER id PK
        INTEGER change_request_id FK
        INTEGER criterion_id FK
        REAL old_score
        REAL new_score
    }
    evaluation_resets {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER project_evaluator_id FK
        TEXT reason
        TEXT items_json
        TEXT reset_at
    }
    result_versions {
        INTEGER id PK
        INTEGER project_id FK
        INTEGER version_no
        TEXT status
        TEXT settings_snapshot
        TEXT summary_snapshot
        TEXT roster_snapshot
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

### 부서, 사용자, 업체

#### departments — 부서

사업의 발주부서이자 부서관리자의 접근 범위를 정하는 기준이다. 전체관리자가 A-19에서 관리한다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| name | TEXT | 필수, UNIQUE | 부서명 |
| is_active | INTEGER | 필수, 기본 1 | 0이면 새 사업과 새 계정에 고를 수 없다. 이미 등록된 사업과 계정은 그대로다. |
| created_at | TEXT | 필수 | |
| updated_at | TEXT | 필수 | |

#### users — 사용자 계정

관리자와 평가위원의 계정이다. 평가위원 풀(A-12)이 곧 `role = 'EVALUATOR'`인 행이다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| login_id | TEXT | 필수, UNIQUE | 로그인 아이디 |
| password_hash | TEXT | 필수 | argon2id 해시 |
| name | TEXT | 필수 | 성명 |
| role | TEXT | 필수, `ADMIN` / `DEPT_ADMIN` / `EVALUATOR` | 전체관리자 / 부서관리자 / 평가위원 |
| evaluator_type | TEXT | `INTERNAL` / `EXTERNAL` | 내부·외부 구분. 평가위원만 값이 있다. |
| department_id | INTEGER | FK departments. `DEPT_ADMIN`이면 필수, `ADMIN`이면 NULL | 부서관리자는 소속 부서. 평가위원은 이 위원을 관리하는 부서이며, NULL이면 모든 부서가 쓰는 공용 위원. 부서가 있는 위원은 그 부서의 사업에만 배정된다([4.4](#44-db에서-강제하는-규칙)) |
| affiliation | TEXT | | 소속(표시용 글자). 권한에는 쓰지 않는다. |
| position | TEXT | | 직위 |
| phone | TEXT | | 연락처 |
| email | TEXT | | 이메일. 안내 메일을 받을 주소이며, 비어 있으면 보낼 수 없다. |
| must_change_password | INTEGER | 필수, 기본 1 | 다음 로그인 때 비밀번호 변경 강제 |
| is_active | INTEGER | 필수, 기본 1 | 0이면 로그인 불가 |
| last_login_at | TEXT | | 마지막 로그인 |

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
| code | TEXT | 필수, UNIQUE | 사업번호. 비워서 등록하면 서버가 등록과 같은 트랜잭션에서 "연도 네 자리 + 연번 네 자리"로 정한다([2.2 가](02-process.md#가-사업-준비-관리자)) |
| name | TEXT | 필수 | 사업명 |
| department_id | INTEGER | 필수, FK departments | 발주부서. 부서관리자의 접근 범위를 정한다. 준비 상태에서 전체관리자만 바꿀 수 있다. |
| description | TEXT | | 사업 개요 |
| budget_amount | INTEGER | | 사업예산(원) |
| estimated_price | INTEGER | | 추정가격(원). 가격 산식에 쓴다. |
| eval_at | TEXT | | 평가 일시 |
| eval_place | TEXT | | 평가 장소 |
| status | TEXT | 필수, `DRAFT` / `OPEN` / `CONFIRMED`, 기본 `DRAFT` | 사업 상태 |
| is_published | INTEGER | 필수, 기본 1 | 0이면 게시 중지. 평가위원의 입력, 점검, 제출, 제안서 열람, 변경 요청, 출력 요청을 거부하고, 조회에는 사업명과 일정만 담아 중지 상태로 답한다. 개시한 뒤에만 바꿀 수 있고, 개시하거나 개시를 취소하면 1로 되돌린다. |
| total_score | REAL | 필수, 기본 100 | 사업 총점. 최하위 항목 배점 합계와 같아야 개시된다. |
| grade_input_mode | TEXT | 필수, `RATIO` / `SCORE`, 기본 `RATIO` | 평가등급의 점수를 정하는 방법. 배점 대비 비율 / 문항별 점수 |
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
| scoring_method | TEXT | `GRADE` / `DIRECT`. `QUAL`이 아니면 NULL | 정성 최하위 문항의 입력 방식(등급 선택 / 점수 직접 입력). 하위 항목이 있는 부문은 NULL |
| sort_order | INTEGER | 필수 | 표시 순서 |

- 한 사업에 `PRICE` 최하위 항목은 1개 이하다.
- 사업이 `DRAFT`가 아니면 추가, 수정, 삭제를 거부한다.

#### grade_levels — 평가등급

`criteria.scoring_method = 'GRADE'`인 문항에서 고르는 등급이다. 이름과 순서는 사업 전체에 하나다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| label | TEXT | 필수, (project_id, label) UNIQUE | 등급명. 예: 수, 우, 미, 양, 가 |
| ratio | REAL | 필수, 0~100 | 배점 대비 비율(%). 앞 등급보다 높을 수 없다(같은 값은 된다). `grade_input_mode = 'SCORE'`면 계산에 쓰지 않고 순서도 보지 않는다. |
| sort_order | INTEGER | 필수 | 표시 순서(높은 등급부터) |

#### criterion_grade_scores — 문항별 등급 점수

`projects.grade_input_mode = 'SCORE'`인 사업에서 `scoring_method = 'GRADE'`인 문항만 행이 있다. 코드에서는 `Criterion.gradeScores` 배열로 다룬다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| criterion_id | INTEGER | 필수, FK criteria | `QUAL` 최하위 항목 |
| grade_level_id | INTEGER | 필수, FK grade_levels, (criterion_id, grade_level_id) UNIQUE | |
| score | REAL | 필수, 0 이상 배점 이하 | 이 문항에서 이 등급의 점수. 소수 둘째 자리까지이며 앞 등급보다 높을 수 없다. |

- 문항마다 모든 등급의 행이 있거나 하나도 없다. 하나도 없으면(`gradeScores`가 `null`) 아직 정하지 않은 것이며 개시할 수 없다.
- `RATIO`로 되돌리면 행을 지운다.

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
| order_no | INTEGER | 필수 | 평가 순서. 평가위원에게 보이는 A업체, B업체의 글자도 이 순서로 정하며 따로 저장하지 않는다. |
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
| original_name | TEXT | 필수 | 올린 파일의 원래 이름. 업체명을 가린 사업에서는 평가위원에게 내려보내지 않는다. |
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
| user_id | INTEGER | 필수, FK users, (project_id, user_id) UNIQUE | `role = 'EVALUATOR'`인 사용자. 공용 위원이거나 사업의 발주부서 소속 위원 |
| status | TEXT | 필수, `ACTIVE` / `EXCLUDED`, 기본 `ACTIVE` | 제외 여부 |
| exclude_reason | TEXT | | 제외 사유. `EXCLUDED`면 필수 |
| submitted_at | TEXT | | 처음 최종제출한 시각 |
| last_seen_at | TEXT | | 이 사업의 평가 화면에 마지막으로 접속한 시각. 진행현황(A-08)의 "최근 접속"에 쓴다. 계정 전체의 마지막 로그인은 `users.last_login_at`이다. |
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
| voided_at | TEXT | | 관리자가 서약을 초기화한 시각. NULL이면 유효. 평가 개시를 취소하면 이해충돌 확인서도 이 값으로 무효가 된다. |

위원 한 명에 종류별로 유효한 서약은 1건이다: `UNIQUE (project_evaluator_id, pledge_type) WHERE voided_at IS NULL`.

#### evaluator_mails — 평가위원 안내 메일 기록

평가위원에게 보낸 안내 메일 한 통이 한 행이다. 발송은 선택 기능이며 개시·확정 조건이 아니다. 규칙은 [업무 프로세스 2.2 마](02-process.md#마-평가위원-안내-메일-선택-기능)에 있다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| project_evaluator_id | INTEGER | 필수, FK project_evaluators | 받은 위원 |
| to_email | TEXT | 필수 | 발송 시점의 주소 |
| subject | TEXT | 필수 | 치환 자리를 채운 제목 |
| body | TEXT | 필수 | 치환 자리를 채운 본문 |
| status | TEXT | 필수, `SIMULATED` / `SENT` / `FAILED` | 시연(발송 안 함) / 발송 / 실패 |
| error_message | TEXT | | 실패 사유. `FAILED`면 필수 |
| sent_by | INTEGER | 필수, FK users | 보낸 관리자 |
| sent_at | TEXT | 필수 | |

추가만 가능하다. 메일 서버의 응답을 받은 뒤에 결과까지 담아 한 번에 추가하고, 재발송은 새 행을 추가한다. `SIMULATED`는 프로토타입에서만 쓴다.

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
| submit_count | INTEGER | 필수, 기본 0 | 제출 횟수. 2 이상이면 재평가가 있었다. 평가를 초기화하면 0으로 되돌린다. |

평가를 초기화해도 행은 지우지 않고 내용이 빈 `DRAFT`로 되돌린다. `change_requests`가 이 행을 가리키기 때문이다. 이때 `saved_at`도 비우며, `saved_at`이 빈 `DRAFT`는 미시작으로 본다.

#### evaluation_resets — 평가 초기화 기록

관리자가 위원 한 명의 평가를 초기화한 기록이다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| project_id | INTEGER | 필수, FK projects | |
| project_evaluator_id | INTEGER | 필수, FK project_evaluators | 초기화한 위원 |
| evaluator_name | TEXT | 필수 | 당시 성명 |
| reason | TEXT | 필수 | 초기화 사유 |
| items_json | TEXT | 필수, JSON | 업체별 초기화 전 내용: 평가 id, 업체 id와 업체명, 상태, 제출 시각, 입력한 항목 수, 제출된 점수와 의견(항목명, 등급명 포함). 제출한 적이 없으면 점수와 의견은 NULL. 평가 id에는 외래키를 걸지 않는다. 개시를 취소하면 빈 평가표가 지워지기 때문이다. |
| reset_by | INTEGER | 필수, FK users | 초기화한 관리자 |
| reset_at | TEXT | 필수 | |

추가만 가능하다. 수정과 삭제는 트리거로 막는다([4.4](#44-db에서-강제하는-규칙)).

#### scores — 정성평가 항목 점수

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK | |
| evaluation_id | INTEGER | 필수, FK evaluations | |
| criterion_id | INTEGER | 필수, FK criteria, (evaluation_id, criterion_id) UNIQUE | `QUAL` 최하위 항목 |
| grade_level_id | INTEGER | FK grade_levels | 고른 등급. 문항의 입력 방식이 `DIRECT`면 NULL |
| score | REAL | 필수, 0 이상 배점 이하 | 항목 점수. 문항의 입력 방식이 `GRADE`면 서버가 정해 넣는다. `RATIO`면 배점 × 비율, `SCORE`면 `criterion_grade_scores`의 점수 |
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
| score | REAL | 필수, 0 이상 배점 이하 | 사업의 `decimal_places` 자리까지만 받고, 입력한 값 그대로 집계에 쓴다(자릿수 처리 없음). 이 값보다 짧게 `decimal_places`를 줄일 수 없다. 점수를 지우면 행을 삭제한다. |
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
| status | TEXT | 필수, `REQUESTED` / `APPROVED` / `REJECTED` / `COMPLETED` / `CANCELLED` | 요청 상태. `CANCELLED`는 평가를 초기화해 끝난 것 |
| requested_at | TEXT | 필수 | |
| reviewed_by | INTEGER | FK users | 승인·반려한 관리자. 요청자와 달라야 한다. |
| review_comment | TEXT | | 검토 의견. 승인·반려 시 필수 |
| reviewed_at | TEXT | | |
| completed_at | TEXT | | 다시 제출한 시각. `CANCELLED`면 초기화한 시각 |
| reopen_snapshot | TEXT | JSON | 승인한 시점의 평가 내용(종합의견, 항목별 등급·점수·의견). `APPROVED`, `COMPLETED`면 필수. 다시 제출할 때 이 값과 견주어 `score_changes`를 만든다. |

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
| settings_snapshot | TEXT | 필수, JSON | 확정 시점의 집계 설정, 평가항목(문항별 입력 방식과 등급 점수 포함), 평가등급, 추정가격, 사업예산 |
| summary_snapshot | TEXT | 필수, JSON | 집계표의 머리 정보: 정성·정량·기술·가격 배점 합계, 최고·최저점 제외를 실제로 적용했는지, 안내 문구 |
| roster_snapshot | TEXT | 필수, JSON | 확정 시점의 명단: 발주부서명, 업체(업체명, 평가 순서, 제외 여부, 입찰가격, 직접 입력한 가격점수의 근거), 평가위원(성명, 소속, 내부·외부, 제외 여부), 확정자와 가격 산식 변경자의 성명 |
| evaluator_count | INTEGER | 필수 | 집계에 들어간 위원 수 |
| confirmed_by | INTEGER | 필수, FK users | |
| confirmed_at | TEXT | 필수 | |
| cancelled_by | INTEGER | FK users | |
| cancelled_at | TEXT | | |
| cancel_reason | TEXT | | 취소 사유. `CANCELLED`면 필수 |

한 사업에 유효한 확정은 1건이다: `UNIQUE (project_id) WHERE status = 'CONFIRMED'`.

확정된 보고서는 세 저장본과 `result_items`만으로 만든다. `vendors`나 `users`를 나중에 고쳐도 확정된 보고서의 이름은 바뀌지 않는다. `summary_snapshot`과 `roster_snapshot`은 저장용이라 코드의 `ResultVersion` 타입에는 없고, 집계(`AggregateResult`)와 보고서 자료(`ReportData`)를 만들 때 쓴다.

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
| 변경이력, 접속·변경 기록, 안내 메일 기록, 평가 초기화 기록은 추가만 가능(수정·삭제 불가) | `score_changes`, `price_formula_changes`, `audit_logs`, `evaluator_mails`, `evaluation_resets`에 `BEFORE UPDATE`, `BEFORE DELETE` 트리거를 두고 `RAISE(ABORT, ...)` |
| 확정된 사업의 가격 산식 수정 불가 | `projects`의 `BEFORE UPDATE OF price_formula_json` 트리거에서 `OLD.status = 'CONFIRMED'`면 `RAISE(ABORT, ...)` |
| 제출된 평가의 점수와 의견은 수정 불가 | `scores`의 `BEFORE INSERT / UPDATE / DELETE` 트리거에서 `evaluations.status = 'SUBMITTED'`면 `RAISE(ABORT, ...)`. `evaluations.overall_comment`의 변경과 제출된 `evaluations` 행의 삭제도 같은 방법으로 막는다. |
| 기록 없는 평가 초기화 불가 | `evaluations`의 `BEFORE UPDATE OF status` 트리거에서 `SUBMITTED`나 `REOPENED`를 `DRAFT`로 바꾸려 하면, 그 평가 id와 지금의 `submitted_at`이 든 `evaluation_resets` 행이 있는지 보고 없으면 `RAISE(ABORT, ...)`. 그래서 초기화는 기록 추가 → 평가를 `DRAFT`로 변경 → 점수와 의견 삭제 순서로 한다. |
| 평가 개시 후 평가기준 수정 불가 | `criteria`, `grade_levels`, `criterion_grade_scores`의 `BEFORE INSERT / UPDATE / DELETE` 트리거에서 `projects.status <> 'DRAFT'`면 `RAISE(ABORT, ...)` |
| 평가 개시 후 집계 설정과 발주부서 수정 불가 | `projects`의 `BEFORE UPDATE` 트리거에서 `OLD.status <> 'DRAFT'`이고 `total_score`, `grade_input_mode`, `comment_required`, `trim_mode`, `decimal_places`, `rounding_mode`, `tie_break_rule`, `negotiation_threshold_rate`, `department_id` 중 하나라도 달라지면(`OLD.x IS NOT NEW.x`) `RAISE(ABORT, ...)`. 추정가격, 사업예산, 평가 일시·장소는 평가중에 바꿀 수 있어 넣지 않는다. |
| 평가가 시작된 사업은 삭제 불가 | `projects`의 `BEFORE DELETE` 트리거에서 `OLD.status <> 'DRAFT'`면 `RAISE(ABORT, ...)` |
| 확정 결과의 점수·순위 수정 불가 | `result_items`의 `BEFORE UPDATE OF` 트리거로 협상 진행 컬럼 외의 변경을 막고, `BEFORE DELETE` 트리거로 삭제를 막는다. |
| 확정 시점의 저장본 수정 불가 | `result_versions`의 `BEFORE UPDATE OF` 트리거로 `status`와 취소 컬럼(`cancelled_by`, `cancelled_at`, `cancel_reason`) 외의 변경을 막고, `BEFORE DELETE` 트리거로 삭제를 막는다. |
| 역할과 부서의 짝 | `users`에 `CHECK`. `DEPT_ADMIN`이면 `department_id`가 있어야 하고 `ADMIN`이면 NULL이어야 한다. |
| 부서 소속 위원은 그 부서의 사업에만 배정 | `project_evaluators`의 `BEFORE INSERT`와 `BEFORE UPDATE OF project_id, user_id`, `users`의 `BEFORE UPDATE OF department_id`, `projects`의 `BEFORE UPDATE OF department_id` 트리거에서, 배정된 위원의 `users.department_id`가 NULL이 아니고 `projects.department_id`와 다르게 되면 `RAISE(ABORT, ...)`. 제외된(`EXCLUDED`) 배정도 함께 본다. |
| 평가 하나에 진행 중인 변경 요청 1건 | 부분 UNIQUE 인덱스 |
| 사업 하나에 유효한 확정 1건 | 부분 UNIQUE 인덱스 |
| 위원 한 명에 종류별 유효 서약 1건 | 부분 UNIQUE 인덱스 |
| 점수 범위, 선택값 | `CHECK` 제약. 배점 이하 여부는 다른 테이블을 봐야 하므로 API에서 검사한다. |

**DB가 막지 못하는 것** — SQLite에는 사용자별로 행을 가리는 기능이 없다. "부서관리자는 소속 부서 사업만"이라는 범위는 API가 막는다. 사업이나 딸린 자료를 id로 찾는 코드를 한곳에 모으고, 그 안에서 `projects.department_id`를 견주어 다르면 없는 자료로 처리한다. 화면마다 따로 검사하면 빠뜨리는 곳이 생긴다.

평가 개시와 개시 취소, 최종제출, 변경 요청 승인, 재평가 후 다시 제출, 평가 초기화, 결과 확정은 여러 테이블을 함께 바꾸므로 각각 하나의 트랜잭션으로 처리한다.

## 4.5 인덱스

외래키 컬럼에는 모두 인덱스를 둔다. UNIQUE 제약으로 이미 생기는 것 외에 아래를 추가한다.

| 테이블 | 컬럼 | 용도 |
|---|---|---|
| criteria | (project_id, parent_id, sort_order) | 평가항목 트리 조회 |
| project_vendors | (project_id, order_no) | 평가 순서대로 조회 |
| evaluations | (project_vendor_id, status) | 업체별 집계, 진행현황 |
| evaluator_mails | (project_id, sent_at) | 안내 메일 기록 조회 |
| change_requests | (status, requested_at) | 승인 대기 목록 |
| audit_logs | (project_id, created_at), (actor_id, created_at), (action, created_at) | 기록 조회 필터 |

## 4.6 설계 메모

- **집계 결과는 확정 전에는 저장하지 않는다.** 화면을 열 때마다 제출된 평가로 계산한다. 저장해 두면 점수가 바뀔 때마다 다시 맞춰야 하고, 어긋날 위험이 생긴다. 확정할 때만 `result_versions`, `result_items`에 저장한다.
- **"미시작" 상태는 행이 없는 것으로 표현한다.** `evaluations` 행은 평가위원이 그 업체에 처음 입력할 때 만든다. 평가를 초기화해 내용이 빈 행도 미시작으로 본다.
- **업체는 마스터(`vendors`)와 참가(`project_vendors`)로 나눈다.** 같은 업체가 여러 사업에 참가해도 기본정보를 한 번만 관리한다.
- **배정 위원과 업체의 부서는 따로 두지 않는다.** 사업에 딸린 자료의 부서는 언제나 `projects.department_id`로 정한다. 두 곳에 두면 어긋날 수 있다.
- **문항별 등급 점수는 `criteria`의 JSON이 아니라 표로 둔다.** 등급을 지우거나 배점을 바꿀 때 외래키와 제약으로 짝이 맞는지 볼 수 있다.
- **로그인 세션 저장 방식은 3단계 구현 때 정한다.** 이 ERD에는 넣지 않았다. 어떤 방식이든 비밀번호가 바뀌면(본인 변경, 초기화, 위원의 관리 부서 변경) 옛 비밀번호로 연 로그인은 끊는다. 본인이 비밀번호를 바꾼 그 로그인만 이어 간다.

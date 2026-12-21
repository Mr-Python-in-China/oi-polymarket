# OI Market

面向算法竞赛的虚拟金牌预测市场。使用 React Router RSC、React 19、TypeScript、Prisma 与 PostgreSQL 18。金牌仅用于模拟，不支持充值、提现或现金兑换。

## 源码目录

- `app/routes/`：路由入口，处理路由级数据加载、跳转和权限检查。
- `app/market/`：市场浏览、盘口和行情、合约规则及市场页面状态。
- `app/trading/`：下单与撤单界面、资产视图、最优报价和待确认请求。
- `app/admin/`：用户管理、建市、市场管理和数值结算表单。
- `app/auth/`：登录、注册、会话和当前用户上下文。
- `prisma/`：数据库模型、迁移和 SQL；`test/` 按单测和集成测试分组。

## 本地运行

项目使用 `.nvmrc` 中的 Node.js 版本和 `package.json` 固定的 pnpm 版本。先创建两个不同的 PostgreSQL 18 数据库。已有环境升级前先阅读下面的迁移说明。

1. 将 `.env.example` 复制为 `.env`。填写 `DATABASE_URL` 和高强度随机 `SESSION_SECRET`，例如使用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 在自己电脑上生成。不要把密钥写入源码。
2. 测试时在运行命令的环境中导出 `TEST_DATABASE_URL`，指向可丢弃的专用 PostgreSQL 测试库。每次集成测试都会重置该库并重跑迁移，勿与开发环境或其他并行测试共用。开发容器通过 Compose 提供两个数据库地址。
3. 在项目根目录按顺序执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm exec prisma migrate deploy
pnpm run typegen
pnpm run dev
```

打开 [本地首页](http://localhost:12968/)。空库不会自动创建示例账户、盘口或赛事。管理员可在首页创建互斥选项、独立判断或数值预测市场。市场参与者可以在详情页兑换全套份额并挂出第一笔卖单。

## 身份与上线

- 未配置 Codeforces 时支持匿名浏览。`/login` 会显示配置提示。真实登录需要配置 `CODEFORCES_OAUTH_CLIENT_ID`、`CODEFORCES_OAUTH_CLIENT_SECRET`，并在 Codeforces 登记实际站点对应的 `/oauth/callback` 地址。授权参数参考 [Codeforces OpenID 配置](https://codeforces.com/.well-known/openid-configuration)。
- 在生产环境中设置 `APP_ORIGIN` 为站点的 HTTPS 源，末尾不带斜线。反向代理应正确传递原始主机和协议。生产会话使用 Secure、HttpOnly 和 SameSite=Lax。
- 保留原有首个注册用户获得管理员角色的规则。首次对外提供服务前，先在受控环境中完成管理员注册。GitHub 协作者身份不授予站内权限。
- 直接从源码部署时，执行 `pnpm install --frozen-lockfile`，然后执行 `pnpm run migrate:deploy` 和 `pnpm run build`，最后用 `NODE_ENV=production pnpm run start` 启动。应用使用同一数据库内的用户、会话、订单、成交与持仓。独立的 Sites 私有模拟盘采用隔离存储，不连接此数据库。

推送到 `main` 并通过 CI 后，GitHub Actions 会构建、验证镜像，并以完整提交哈希为标签推送至 `ghcr.io/mr-python-in-china/oi-polymarket`。

重跑同一提交会复用已发布且提交标签匹配的镜像，再做启动检查，不覆盖 SHA 标签。`:main` 不会回退到旧提交；若主分支被强制推送并改写了已发布版本的历史，请确认新历史上要部署的镜像后手动更新 `:main`。

### 在容器中迁移数据库

部署前先备份数据库，并在数据库副本上演练迁移。对于与旧版应用不兼容的迁移，先停止旧应用及相关后台任务。使用与待部署应用相同的完整提交哈希镜像执行一次性迁移：

```sh
IMAGE='ghcr.io/mr-python-in-china/oi-polymarket:<完整提交哈希>'
docker pull "$IMAGE"
docker run --rm --env-file /受保护路径/production.env "$IMAGE" \
   pnpm run migrate:deploy
```

环境文件中的 `DATABASE_URL` 必须指向容器可访问的生产数据库，迁移账号须具有所需权限；容器内的 `localhost` 不指向宿主机。使用与应用相同的 Docker 网络或可访问的数据库地址，并妥善保护环境文件。迁移成功后再启动同一镜像；失败时停止部署并排查，不要假设旧镜像仍兼容已迁移的数据库。不要对生产数据库运行 `migrate dev` 或 `migrate reset`。

**构建数据库有变更时，必须加 `--no-cache` 重建镜像。** 更换 `DATABASE_URL`、重建数据库或修改数据库结构后，都不要复用构建缓存。BuildKit 不会把密钥值或外部数据库状态计入缓存键；缓存命中会跳过构建阶段的迁移和 TypedSQL 生成。先将 `DATABASE_URL` 导出为可丢弃的专用构建数据库连接地址（不要使用生产库），再执行：

```sh
docker build --no-cache --network host --secret id=database_url,env=DATABASE_URL --tag oi-polymarket:local .
```

部署时需提供生产环境变量，容器默认监听 3000 端口。生产数据库迁移需在部署前单独执行，不会在容器启动时自动运行。

## 虚拟金牌与撮合规则

每套抵押 1,000 金牌，包含同一市场每个选项各一份。截止前可拆分或整套合并。可用金牌存入 `User.money`，可用份额存入 `Position.quantity`，作为挂单担保的资产已从可用数中扣除。报价为每份 0 到 1,000 整数金牌，单笔数量为 1 至 1,000,000 份。

- 通过 `submit_order` 提交限价订单。先冻结买单上限金额或卖单已有份额，再按价格和订单编号撮合，按在先订单价格成交，返还买方价差。同一用户的买卖单也可撮合，仍须有足额金牌及份额担保，自成交按普通成交计入价格和成交量。
- 撤销 `OPEN` 或 `PARTIALLY_FILLED` 订单会释放未成交部分的担保。撤单只允许订单所有者执行。已撤单保留剩余份额作为历史记录，状态为 `CANCELLED`。
- 到期或结算后不再接受新委托和份额兑换，未成交单在手动撤单或结算时退回。管理员可在截止前结算，不改变原截止时间。对于互斥选项和独立的二元市场，管理员选择唯一胜出选项后，系统撤销剩余挂单，每份胜出份额兑付 1,000 金牌，清空该市场持仓。同一结算重试不会重复付款，已受理的委托和兑换请求仍可安全重试，但不能变更结算结果。
- 价格来自最近一笔成交。无成交显示空值，选项价格独立变化。走势图最多返回最近 240 笔成交。订单簿只显示聚合数据。账户身份由服务端会话确定。
- 下单与份额兑换使用独立市场锁。跨市场按用户编号顺序锁定涉及的钱包，结算、撤单和开考处理保留排他锁。成交与吃单受理时刻使用同一 UTC 时间。默认限价采用对手方向最优报价，包含自己的挂单。
- 未确认的下单、整套兑换、建市和批量撤单请求按账户暂存于当前标签页，刷新后可核对回执。相同操作重试复用编号，确认后再次下单会生成新编号。关闭标签页、禁用存储或更换设备时，应先核对订单和余额。写入成功但行情读取失败时，单独显示操作结果。

## 用户管理

管理员可从首页或市场管理页进入「用户管理」(`/admin/users`)，按 Codeforces 用户名、站内 ID 和角色筛选已注册用户。选择普通用户，点击「设为管理员」，核对用户名和 ID 后确认授权。新管理员从下一次请求起即可管理市场和新增管理员，无需重新登录。站内无法撤销任何管理员的权限。

部署前执行 `pnpm exec prisma migrate deploy`。授权和记录写入在同一事务中完成，每个用户最多一条授权记录。「授权记录」显示授权人、新增管理员及授权时间，用户名显示当前名称。首位注册用户自动成为管理员的规则保持不变，不为已有管理员补写历史记录。

## 市场管理

管理员可从首页的「管理市场」进入 `/admin/markets`，按标题或描述搜索，并按市场类型、结算状态和可见性筛选。独立判断按组展示，点击市场进入 `/admin/market/:marketId/manage`。普通用户无权访问后台。

公开市场链接为 `/market/:marketId`。

1. 修改标题、描述和选项文字后点击「保存文字」。独立判断的组标题与描述会同步整组，判断项标题及选项文字只修改当前项。结算后仍可修改文字，但不能修改时间、选项角色或结算结果。
2. 选择胜出选项，或输入数值结果并核对每份兑付，再确认结算。允许提前结算；结算不可撤销，会撤销剩余挂单、返还担保并兑付持仓。独立判断需逐项结算。
3. 全部结算后可隐藏市场。独立判断只能整组隐藏；隐藏后公开详情返回 404，后台仍可查看和恢复显示，历史记录及结算收益不变。

若提示操作已完成但刷新失败，应点击「刷新」核对结果后再继续，不要把刷新失败视为写入失败。

## 三种市场

管理员管理接口支持修改市场标题、描述及已有选项文字，结算后仍可修改；不修改截止时间、选项角色和结算结果。独立判断的组标题与描述统一更新，各判断项及其选项文字独立修改。仅已结算市场可隐藏或恢复显示，独立判断必须全部结算后整组隐藏。隐藏市场不出现在公开列表中，公开详情视为不存在；后台仍可读取，不删除历史记录或改变结算收益。

- 互斥选项适用于只有一个正确答案的问题，可设置 2 到 16 个选项。
- 独立判断适用于多个答案可同时成立的问题。创建时填写 2 到 16 个条件，同组每项有独立的是非盘口、抵押、挂单与结算。可在同一页比较各项「是」的走势，切换选项即可交易。管理员需分别判定每个条件，允许全部为是或全部为否。入口为 `/?type=independent`。
- 数值预测可直接输入分数、排名或其他数值。管理员设定上下限和单位，数值绝对值最多为一百万，支持两位小数。仅接受区间内的结算值，创建时应明确超出区间的折算规则。排名数字越小名次越靠前。入口为 `/?type=numeric`。

数值市场每套包括一份看高和一份看低。每份看高按 `1000 × (结果 - 下限) / (上限 - 下限)` 四舍五入到整金牌。看低按 1,000 减去看高兑付。以 0 至 600 分的市场为例，结果 450 分时，看高兑付 750，看低兑付 250。输入预测值时换算成整数委托价，成交后图表显示所选方向的成交价折算值。委托换算最多保留五位小数，结算输入仍为两位小数。两个方向独立成交，其最新价格未必互补。无成交时不引用另一方向的价格。

## 开考保护与多选项走势

创建市场时可填写北京时间的开考时间，必须在未来且不晚于交易截止时间。未设置开考时间的市场沿用原规则。账户在「我的资产」中默认开启自动撤单，交易面板可单独覆盖或恢复默认。开考时只撤销该用户在本市场的考前挂单余量，退还担保，持仓和考后新单不变。临时需要退出盘口时，可在详情页的「我的订单」中一次撤销本人当前市场的全部挂单。

迁移 `20261212000400_exam_orders` 在已启用 pg_cron 的目标库每分钟处理到期事件。无论是否启用调度器，服务端也在读取、偏好变更、份额兑换和撮合前处理到期事件。未启用调度器且无人访问时，账本在下次操作时补记。考试开始时间、偏好和订单撮合在同一事务锁下判定。已处理的开考不会因事后更改个人设置再次执行。

三个或更多互斥选项共用一条时间轴，点击图例可切换曲线。选择要交易的选项请用订单簿或下单区的选项按钮。

## 资产排行榜

登录后进入「资产榜」或访问 `/?leaderboard=1`，可搜索选手或定位自己。同分并列，搜索不改变名次。榜单按需查询，仅返回昵称、汇总成绩和本人标记。

- **已结算盈利** 按已结算市场累计净收益。每笔有担保成交给买家计入（每份兑付 − 成交价）× 成交量，卖家计入相反金额。整套拆分或合并与整套兑付均为 1,000 金牌，净贡献为零。已卖出的份额也等市场结算再入榜。挂单、退款和旧版无担保成交不计入。
- **收益率** 为已结算盈利除以初始金牌，百分数保留六位小数参与排名。初始金牌缺失或为零时仅跳过收益率榜。
- **金牌余额** 为可用金牌加未成交买单冻结的金牌。单纯挂单和撤单不改变余额排名。
- **个人参考总资产** 仅本人可见。卖单冻结份额仍计入持仓。每套按 1,000 金牌分摊，零散份额按该选项最新成交价估算，暂无成交时暂计零。该估值不保证可以卖出，也不进入排名。
- 行情每 30 秒更新，按选项索引取最近 240 笔成交，累计成交额独立维护。打开榜单时才汇总成绩，默认只读本人未完成订单，历史订单按需每次加载 50 笔。私有模拟站使用独立数据。

## 迁移现有数据库

`20261218000000_rename_event_to_market` 会原地改名市场表和关联列，不重建表或重编号。上线前应备份并用数据库副本演练升级；维护窗口内停止旧应用实例及相关后台任务，执行 `pnpm exec prisma migrate deploy`，再切换到新构建并恢复任务。旧构建不能连接改名后的数据库。已打开的旧页面应刷新后继续操作；待确认订单的重试键仍可复用。

**先备份，并暂停旧版本写入。** 新增迁移按目录顺序执行，依次增加撤单状态、更新账本函数、增加初始金额字段、开考保护和交易统计。`20261212000600_market_integrity` 以有担保订单受理时间修复成交时间，回填成交额与已结算盈利，旧版无担保时间保持原样。大库请预留迁移时间。数值和分组迁移 `00500` 与 `00700` 为每个方向记录明确角色。历史选项名称不符合「看高／看低」或「是／否」、已兑付方向冲突或同组日程不一致时，迁移将停止，应先核对历史数据。同组开考和截止时间须在同一事务中一起修改。旧版订单没有冻结资金或记录可兑付持仓。迁移将旧订单标记为 `backed=false`，取消全部旧版未完成挂单，保留历史成交与展示价格，不从旧记录追补结算权益。新订单才会冻结并转移资产。任何历史权益调整需由项目方另行核对。

## 检查

```sh
pnpm run test:unit
pnpm test
pnpm run typecheck
pnpm run precommit
pnpm run build
```

集成测试会重置 `TEST_DATABASE_URL` 指向的 PostgreSQL 数据库并重放迁移，必须使用可丢弃的专用库，不能使用开发库或生产库。授权测试使用本地生成的测试签名，不会调用 Codeforces。Windows 如使用 pnpm 的命令脚本，请确保 Node 子进程可以执行 pnpm 或使用开发容器。

## Session Cleanup

Sessions are stored in PostgreSQL. A session with a non-null `expires` value is
removed automatically when that value is in the past. The cleanup job runs
once per hour through PostgreSQL `pg_cron`; sessions with `expires IS NULL` are
treated as non-expiring.

### Development Container

The development container builds `.devcontainer/postgres.Dockerfile`, which
installs `pg_cron` and loads it with `shared_preload_libraries`. Applying the
Prisma migrations creates both the extension and the
`cleanup-expired-sessions` job. The job runs at the start of every hour in UTC.

After pulling this configuration into an existing development environment,
rebuild and recreate only the database container so the new image is used,
then apply the pending migration:

```bash
docker compose -f .devcontainer/docker-compose.yml build db
docker compose -f .devcontainer/docker-compose.yml up -d db
pnpm exec prisma migrate deploy
```

The existing `db_data` volume can be kept. Delete it only when resetting local
database data is acceptable:

```bash
docker compose -f .devcontainer/docker-compose.yml down -v
```

### Production PostgreSQL

The production database administrator must install and enable the `pg_cron`
extension. The exact package name depends on the PostgreSQL distribution; for
PostgreSQL 18 on Debian/Ubuntu it is commonly `postgresql-18-cron`.

1. Add `pg_cron` to `shared_preload_libraries` in `postgresql.conf` and set
   `cron.database_name` to the application database.
2. Restart PostgreSQL.
3. Apply the Prisma migrations as a user allowed to create extensions and
   schedule cron jobs. The migration creates `pg_cron`, the `Session.expires`
   index, and the cleanup job:

```bash
pnpm exec prisma migrate deploy
```

Use `SELECT * FROM cron.job;` to verify the schedule and
`SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;` to
inspect recent runs. Ensure the role used by `pg_cron` can connect to the
application database and delete rows from `"Session"`.

If enabling extensions is not possible, configure the host's system cron or
the hosting provider's scheduled job to execute the same `DELETE` statement
with `psql` once per hour. Do not use an in-process Node.js timer as the only
production scheduler, because it is not reliable across restarts and multiple
application instances.

# OI Market

面向算法竞赛的虚拟金牌预测市场。使用 React Router RSC、React 19、TypeScript、Prisma 与 PostgreSQL 18。金牌仅用于模拟，不支持充值、提现或现金兑换。

## 本地运行

项目使用 `.nvmrc` 中的 Node.js 版本和 `package.json` 固定的 pnpm 版本。先创建两个不同的 PostgreSQL 18 数据库。已有环境升级前先阅读下面的迁移说明。

1. 将 `.env.example` 复制为 `.env`。填写 `DATABASE_URL` 和高强度随机 `SESSION_SECRET`，例如使用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 在自己电脑上生成。不要把密钥写入源码。
2. 测试时在运行命令的环境中导出 `TEST_DATABASE_URL`，指向闲置的专用测试库。开发容器通过 Compose 提供两个数据库地址。
3. 在项目根目录按顺序执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm exec prisma migrate deploy
pnpm run typegen
pnpm run dev
```

打开 [本地首页](http://localhost:12968/)。空库不会自动创建示例账户、盘口或赛事。管理员可在首页创建 2 到 16 个结果互斥的选项。市场参与者可以在详情页兑换全套份额并挂出第一笔卖单。

## 身份与上线

- 未配置 Codeforces 时支持匿名浏览。`/login` 会显示配置提示。真实登录需要配置 `CODEFORCES_OAUTH_CLIENT_ID`、`CODEFORCES_OAUTH_CLIENT_SECRET`，并在 Codeforces 登记实际站点对应的 `/oauth/callback` 地址。授权参数参考 [Codeforces OpenID 配置](https://codeforces.com/.well-known/openid-configuration)。
- 在生产环境中设置 `APP_ORIGIN` 为站点的 HTTPS 源，末尾不带斜线。反向代理应正确传递原始主机和协议。生产会话使用 Secure、HttpOnly 和 SameSite=Lax。
- 保留原有首个注册用户获得管理员角色的规则。首次对外提供服务前，先在受控环境中完成管理员注册。GitHub 协作者身份不授予站内权限。
- 完成迁移后执行 `pnpm run build`，使用 `pnpm start` 启动。应用使用同一数据库内的用户、会话、订单、成交与持仓。独立的 Sites 私有模拟盘采用隔离存储，不连接此数据库。

## 虚拟金牌与撮合规则

每套抵押 1,000 金牌，包含同一市场每个选项各一份。截止前可拆分或整套合并。可用金牌存入 `User.money`，可用份额存入 `Position.quantity`，作为挂单担保的资产已从可用数中扣除。报价为每份 0 到 1,000 整数金牌，单笔数量为 1 至 1,000,000 份。

- 通过 `submit_order` 提交限价订单。先冻结买单上限金额或卖单已有份额，再按价格和订单编号撮合，按在先订单价格成交，返还买方价差。同一用户不能自成交。
- 撤销 `OPEN` 或 `PARTIALLY_FILLED` 订单会释放未成交部分的担保。撤单只允许订单所有者执行。已撤单保留剩余份额作为历史记录，状态为 `CANCELLED`。
- 到期不再接受新委托，未成交单在手动撤单或结算时退回。管理员选择唯一胜出选项后，系统撤销剩余挂单，每份胜出份额兑付 1,000 金牌，清空所有持仓。同一结算重试不会重复付款。
- 价格来自最近一笔成交。无成交显示空值，选项价格独立变化。走势图最多返回最近 240 笔成交。订单簿只显示聚合数据。账户身份由服务端会话确定。
- 使用事务级全局账本锁保证跨选项和跨钱包的一致性。当前实现面向小型社区，读取会汇总全站市场，尚未做大规模并发压测。

## 开考保护与多选项走势

创建市场时可填写北京时间的开考时间，必须在未来且不晚于交易截止时间。未设置开考时间的市场沿用原规则。账户在「我的资产」中默认开启自动撤单，交易面板可单独覆盖或恢复默认。开考时只撤销该用户在本市场的考前挂单余量，退还担保，持仓和考后新单不变。临时需要退出盘口时，可在详情页的「我的订单」中一次撤销本人当前市场的全部挂单。

迁移 `20261212000400_exam_orders` 在已启用 pg_cron 的目标库每分钟处理到期事件。无论是否启用调度器，服务端也在读取、偏好变更、份额兑换和撮合前处理到期事件。未启用调度器且无人访问时，账本在下次操作时补记。考试开始时间、偏好和订单撮合在同一事务锁下判定。已处理的开考不会因事后更改个人设置再次执行。

三个或更多互斥选项共用一条时间轴，点击图例可切换曲线。选择要交易的选项请用订单簿或下单区的选项按钮。

## 资产排行榜

登录后从导航栏进入「资产榜」或访问 `/?leaderboard=1`，可按总盈利、收益率与总资产排序、搜索选手或定位自己。各榜均按降序排列，同分并列并跳过所占名次。搜索不重新计算名次。访客无法查询榜单。登录用户只能看到其他账户的用户名和汇总成绩，无法获得其他账户的订单、持仓、可用金牌或身份标识。

- 总资产由可用金牌、未成交买单冻结金额和未结算持仓估值组成。未成交卖单的份额仍归卖方。按市场先将完整套数按每套 1,000 金牌计入，并在各选项间分摊。其余份额使用最新成交价。只有一个选项缺价时取 1,000 减去已知价格总和，最低为零。多个选项缺价时，未成套的缺价份额暂计零。估值可能受小额成交影响，不能保证可以按此价格卖出。
- 总盈利为总资产减去初始金牌，含持仓浮动盈亏。初始金额未知时不参加总盈利排名。收益率以首次注册时记入的金牌为基准，取百分数后保留六位小数参与排名。重复登录不会重设基准。旧账户若已有交易或兑换记录且缺失初始金额，或初始金额为零，收益率显示为「—」，仅参加总资产榜。
- 用户、持仓、挂单和成交在同一事务快照中读取。当前页面每 30 秒刷新，操作完成后立即刷新。个人私有站的示例选手为可隐藏的固定参考数据，不会进入 PostgreSQL 榜单。

## 迁移现有数据库

**先备份，并暂停旧版本写入。** 新增迁移按目录顺序执行，依次增加撤单状态、更新账本函数、增加初始金额字段和开考保护。旧版订单没有冻结资金或记录可兑付持仓。迁移将旧订单标记为 `backed=false`，取消全部旧版未完成挂单，保留历史成交与展示价格，不从旧记录追补结算权益。新订单才会冻结并转移资产。任何历史权益调整需由项目方另行核对。

## 检查

```sh
pnpm run test:unit
pnpm test
pnpm run typecheck
pnpm run precommit
pnpm run build
```

集成测试在专用 PostgreSQL 库运行，自动执行迁移，使用临时用户及订单，并在测试结束后清理。授权测试使用本地生成的测试签名，不会调用 Codeforces。Windows 如使用 pnpm 的命令脚本，请确保 Node 子进程可以执行 pnpm 或使用开发容器。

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

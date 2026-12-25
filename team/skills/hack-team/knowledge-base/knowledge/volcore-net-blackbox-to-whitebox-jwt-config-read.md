# Vol.Core .NET 后台「黑转白」实录：Swagger 指纹→源码审计→配置接口直读 JWT 密钥→二次伪造

- 标签: volcore-blackbox-to-whitebox
- 概括: .NET 后台黑盒全受阻后经框架指纹下载源码审计，/string/{key} 配置读取接口直读真实 JWT 密钥完成二次伪造
- 类型: fact
- 日期: 2026-12-15

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

**来源与证据等级**：FreeBuf 实录《从黑盒到白盒：一次 .NET 后台渗透实录》
（https://www.freebuf.com/articles/web/516283.html，发布 2026-12-03 16:01，
作者第一人称实操叙述）。**单源一手（作者自述），未独立复现**；技术链与字段
结构按 observed（文章自述）记录，利用效果按 inferred 对待。无 CVE/编号，
无在野指标，属方法论型知识资产。

**目标画像**：后台登录页，JSON 提交；响应头 `IIS 7.5 + ASP.NET 8`
（当场排除 Java/Fastjson 路线）；验证码 Base64 内嵌返回（现有爆破工具不支持，
需自写中转脚本 OCR，作者放弃）；findsomething 插件 fuzz 接口全 403。

**六步攻击链**：

1. **黑盒常规全败**：弱口令爆破（验证码挡）/ 删验证码字段（服务端校验
   "不能为空"挡）/ 改返回包（仅见 JWT 响应格式，前端无参数可翻）/
   接口 fuzz（403）——只剩扫目录。
2. **Swagger 未授权**：目录扫描命中 Swagger 文档。接口绝大多数需鉴权，
   匿名可访问的字典类接口无敏感信息；但响应暴露框架指纹 **Vol.Core**
   （国内开源 .NET 后台框架）——指纹到手即黑转白触发器。
3. **源码审计·加密逻辑**：SQL 初始化文件存默认 admin 密码（非 Base64，
   加密存储）→ 配置文件找到 Key 但直接解不开 → 全局搜索 `decrypt` 定位
   解密函数。**假命名陷阱：函数命名 `Des`，内部实调 AES，密钥取配置值
   前 16 位**——凭函数名选算法/直接拿 Key 都会失败，算法与密钥派生必须看实现。
   解出默认 admin 密码 → 登录失败（已被改）。
4. **JWT 伪造·第一次失败**：配置文件同时存 JWT 密钥；源码全局搜索 `jwt`
   定位签发逻辑，payload 六字段：`jti`（用户 ID）/`iat`/`nbf`/`exp`
   （时间戳三件）/`iss`（Issuer）/`aud`（Audience）——Vol.Core 默认值
   `iss=vol.core.owner` / `aud=vol.core`（框架指纹级默认配置，可复用于同框架目标）。
   用配置文件默认密钥签发 → 401（密钥已被改）。
5. **转折·被忽略的接口**：作者审了半小时确认「Swagger 接口与代码接口一一对应，
   不存在未授权接口」——此结论错在样本不全。重读原始接口文档发现
   **`GET /string/{key}`（tag: ApiConfig）**：path 参数型接口，
   **findsomething 插件不提取（fuzz 盲区）**。语义不明 → 丢给 AI 生成常见
   key 挨个试：`string/Path`→系统环境变量、`string/username`→系统用户名、
   `string/os`→Windows。回头读接口定义 + 源码匹配确认：**接口=按 key 从
   配置文件返回字符串值**。于是用它把**真实 JWT 签名密钥读出来**。
6. **二次伪造·拿下后台**：真实密钥重签 JWT → 用户列表接口返回
   **1000+ 条用户数据且含密码字段** → 用第 3 步审出的 AES 密钥解密密码
   （存在 123456 类弱口令，用户名为中文姓名）→ 登录页抓包改返回包+
   添加有效 token 绕过前端校验进后台。附带：上传接口需 token，且因服务器
   配置 aspx 不解析，getshell 未成（止步于数据泄露+后台权限）。

**教义（本条核心增量，可迁移）**：

- **黑转白触发器**：响应/接口暴露开源框架指纹（Vol.Core 及同类）→ 立即
  下载源码，黑盒受限信息（payload 结构、加密逻辑、接口语义、默认凭据）
  全部转白盒取证；黑盒阶段的失败不必硬刚，转为找指纹。
- **「一一对应、无未授权接口」结论不可信**：样本是浏览器插件的提取结果。
  path 参数型接口（`/string/{key}`）不在插件提取范围=字典 fuzz 盲区；
  判定攻击面必须读原始 swagger.json/openapi.json 全量 paths，不信中间层输出。
- **配置读取接口=运行时密钥泄露通道**：默认密钥全部改掉 ≠ 安全。按 key
  取配置值的调试/工具接口一旦未鉴权，可直接读出真实 JWT 签名密钥/AES 密钥，
  把「密钥爆破」降级为「密钥直读」。
- **假命名陷阱**：算法看实现不看函数名（`Des`→AES）；密钥派生看代码
  （配置值前 16 位截断）。跨语言迁移同理（名字叫 SM4 实为 AES-XOR 之类）。
- **前端校验=装饰**：登录态由前端 JS 判 token → 改返回包塞有效 token 即进；
  后台权限必须服务端会话/路由级校验。

**蓝队防御清单**（同框架自查）：① Swagger 生产环境禁用或鉴权；
② 配置读取类接口（ApiConfig/string/{key}）必须鉴权 + key 白名单
（或直接删除）；③ 用户列表接口禁止返回密码字段（哪怕加密存储）；
④ 密码加密密钥与 JWT 密钥不得与开源框架默认配置文件同构放置；
⑤ 服务端会话校验，不信任前端 token 判断；⑥ 加密函数命名与实现一致，
密钥派生逻辑入审计清单；⑦ 响应头剥离服务器/框架指纹。

**覆盖判定证据（2026-12-15 实测 grep）**：hack-team 全库（.md/.py/.yaml/.json，
排除 .git）——`Vol.Core`/`vol.core`/`VolPro`/`findsomething`/`ApiConfig`/
`JWT伪造`/`JWT 伪造`/`forge JWT`/`返回包`/`改包`/`配置读取接口` **全部零命中**；
`ASP.NET` 仅 1 处索引行（reverse-ecosystem-index/data/entries.json）、
`aspx` 仅 2 处（aboutsecurity-arsenal 索引，无利用打法）——.NET 后台框架
渗透打法面近乎空白（库以 Java/PHP/JS 生态为主）。
**机制面等效承载**：`redteam-auth` 有 JWT none 算法/hashcat -m 16500 弱密钥
爆破执行面，但无「源码定位 payload 结构+配置直读真实密钥」白盒前置路径；
`unauth-path-key-hunt` 密钥猎杀为路径/文件面（.env/备份/日志），无运行时
配置读取接口通道；Swagger 在 unauth-path-key-hunt 仅作为「路径已通后 API
全方法测试」的路由词，无「Swagger→框架指纹→源码下载审计」黑转白打法。
知识资产层增量成立。

**红队验证路径**（授权目标，供 exploit 参考）：
- Swagger 未授权+全量接口：`curl -sk https://<target>/swagger/index.html`
  + `/swagger/v1/swagger.json`（版本号按实际），jq 全量提取 paths
  （**含 path 参数型接口**，不用浏览器插件当唯一来源）。
- 框架指纹确认：响应 body/报错页找 `Vol.Core`/`vol.core` 特征串，
  或 swagger.json 的 title/info 字段。
- 源码审计：Vol.Core gitee 开源仓下载，`grep -rn "decrypt\|AES\|DES\|jwt"`，
  确认实际算法与密钥派生（不看函数名）；核对 iss/aud 默认值。
- 配置读取接口探测：key 字典（Path/username/os/ConnectionStrings/AppKey/
  Jwt/Token/Secret…）逐个 `GET /string/<key>`，返回敏感值即通道成立。
- 二次伪造：`python3 -c "import jwt; print(jwt.encode({...六字段...},
  '<读出的真实密钥>', algorithm='HS256'))"` → 带 token 调用户列表接口
  验证权限；密码字段按源码 AES 实现（前 16 位密钥）解密。
- 全程仅限授权 scope；配置接口只读不写，避免破坏配置文件。

**同族迁移**：任意「开源后台框架 + Swagger 未授权 + 存在按 key 取配置/
调试接口」组合（Java 的 druid stat/actuator env、.NET 的 ApiConfig、
Node 的 debug 接口）共享同一形状：**指纹→源码→配置直读→密钥→伪造**。

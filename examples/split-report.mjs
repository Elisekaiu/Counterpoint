import {splitReport} from '../src/terminal-report.mjs';

const report = `小屏的叠图间距已经修好了。深浅主题都看过，待确认是否顺手调整桌面版。

## 交接详情
- 改了叠图容器的间距，没有碰回报和视频。
- 用合成截图检查了 390 像素宽的日夜模式。
- 桌面版未改。下一位可以先看预览 #42。`;

const {summary,handoff}=splitReport('work',report);
console.log('给人看的回报：'+summary);
if(handoff)console.log('\n可折叠的交接资料：\n'+handoff);

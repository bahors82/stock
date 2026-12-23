'use strict';

/**
 * 定时任务示例（空操作）
 * Egg 会自动加载 app/schedule 下的文件。
 * 这里保留一个可运行但什么都不做的任务，演示定时任务的写法，
 * 后续可在此接入真实的行情同步逻辑。
 */
module.exports = app => {
  return {
    schedule: {
      interval: '1h',
      type: 'worker',
      immediate: false,
      disable: !app.config.enableExampleSchedule,
    },
    async task(ctx) {
      // 空操作：按需打开日志或在此编写业务逻辑
      // ctx.app.logger.info('[example_task] 定时任务执行（空操作）');
    },
  };
};

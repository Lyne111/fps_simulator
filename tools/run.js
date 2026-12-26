// 运行拼好的游戏源码：包成一个函数来跑。比放进 vm 的独立环境快好几倍（那里每次查全局变量都很慢）
// vars 里的名字在代码里可以直接用；代码用 return 交回结果
module.exports = (code, vars = {}) => new Function(...Object.keys(vars), code + '\n')(...Object.values(vars));

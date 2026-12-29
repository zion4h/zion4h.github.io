---
title: 用 tc 和 IFB 限制宿主机的上下行带宽
date: 2025-04-30 14:52:44
updated: 2026-12-29 19:00:00
categories: [Linux, Network]
toc: true
topic: 运维实战
tags: [Linux, 网络]
keywords: [限速, 流控]
---

要限制一台 Linux 主机的上传和下载速度，可以使用内核自带的流量控制工具 tc。上传限速一条命令就够，下载限速则要借助虚拟网卡 IFB。本文记录我在一台 KVM 宿主机上的配置过程。

我主要参考了 [ArchWiki 的 Advanced traffic control](https://wiki.archlinux.org/title/Advanced_traffic_control)。资料中建议关闭 **TCP 分段卸载（TSO）**：开启后，内核会把很大的包直接交给 tc，限速可能因此不够准确。我没有遇到明显的问题，但为保险起见，还是把每台宿主机的 TSO 都关掉了（参考 [SUSE 的说明](https://www.suse.com/support/kb/doc/?id=000016894)）。

<!--more-->

## 为什么要限制宿主机

这台物理服务器运行着 8 个 KVM 虚拟机，分别承载实时推理与文件同步等业务。当虚拟机切换模型或版本时，需要从主机预置的模型仓库拉取大体积文件。为了减少公网带宽的浪费，我把模型下载和镜像更新统一放到宿主机上，由它先从外网下载，再让虚拟机通过 10 GbE 内部网络同步（实测约 380 MB/s，接近磁盘速度）。

问题很快就出现了：

1. 宿主机用 wget 或 aria2c 全速下载时，会占用 200 Mbit/s 以上的公网带宽。
2. 虚拟机的日常业务随之变慢，尤其是用户上传日志和回传推理结果，会出现高延迟、重传甚至超时。
3. trickle 或 `aria2c --max-download-limit` 只能限制单个程序，管不到 dnf、apt 这类下载，它们同样会占满带宽。

因此，我希望做到三点：
- 虚拟机不限速，业务可以用满带宽；
- 宿主机上传不超过 50 Mbit/s，下载不超过 100 Mbit/s；
- 配置可以写成脚本，方便随系统启动执行。

tc 配合 IFB 虚拟网卡正好可以满足：
- 上传：在宿主机网卡的出口挂一个 tbf 队列；
- 下载：把网卡入口的流量重定向到 IFB，再在 IFB 上限速；
- 虚拟机走另外的网卡，不加任何规则。

## IFB 是怎么工作的

Linux 在 **ingress**（入口）方向只能做 *policing*，也就是丢弃超速的包，不能做 *shaping*，也就是让包排队、匀速放行。IFB 把“入口流量”变成“出口流量”，这样就能使用 TBF、HTB、FQ-CoDel 等各种出口队列来限速。

下图是数据包经过 Linux 内核的完整路径，本文只需要看两个位置：左侧的 `ingress (qdisc)` 和右侧的 `egress (qdisc)`。图中没有画 IFB，它就接在左侧 `ingress (qdisc)` 这一步。

<figure><a href="/img/posts/netfilter-packet-flow.svg"><img src="/img/posts/netfilter-packet-flow.svg" width="1650" height="525" alt="数据包经过 Linux 网络协议栈的路径"></a><figcaption>图：<a href="https://commons.wikimedia.org/wiki/File:Netfilter-packet-flow.svg">Jan Engelhardt</a>，<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>，加了白底</figcaption></figure>

以网卡 `eno1` 和虚拟网卡 `ifb0` 为例，下载的数据包会经过这几步：

1. 网卡收到数据包，驱动把它交给内核。
2. 数据包到达 `eno1` 的 ingress qdisc（句柄为 `ffff:`），被 `mirred egress redirect dev ifb0` 重定向到 `ifb0`。
3. 数据包在 `ifb0` 的出口队列里排队，按设定的速度放行，下载限速就发生在这里。
4. 放行后，数据包回到 `eno1` 的接收路径，继续经过 netfilter 和路由，最后交给宿主机上的程序。

上传不需要经过 IFB。程序发出的数据包在 `eno1` 的 egress qdisc 排队，再由驱动发出。

有几点需要注意：

- IFB 不能提前拦住流量。数据包到达 `ifb0` 时，已经占用过公网带宽了，限速靠的是延迟和丢包，让对方的 TCP 自己慢下来。
- 重定向发生在 netfilter 之前，所以 iptables 或 nftables 看到的是限速之后的流量，不会重复计数。
- TSO、GRO 会产生很大的包，影响限速的准确度，建议至少关闭 TSO 和 GSO。

参考阅读：

- [Linux Foundation Wiki：IFB](https://wiki.linuxfoundation.org/networking/ifb)
- [StackExchange: “How is the IFB device positioned in the packet flow of the Linux kernel?”](https://unix.stackexchange.com/questions/288959/how-is-the-ifb-device-positioned-in-the-packet-flow-of-the-linux-kernel)

## 网络结构

虚拟机使用 ensp35（48g-3）或 eno2（48g-4）网卡，宿主机统一走 eno1。两者本来就是分开的，所以只需要在 eno1 上配置，不会影响虚拟机。

如果虚拟机和宿主机共用一张网卡，下面的规则会把虚拟机也一起限住，需要另外按地址区分流量。

## 配置限速

### 1. 创建虚拟网卡

```sh
modprobe ifb numifbs=0
ip link add ifb0 type ifb
ip link set ifb0 up
```

`modprobe ifb` 默认会直接建好 `ifb0` 和 `ifb1`，再执行 `ip link add` 就会提示已存在，所以这里加上 `numifbs=0`，由自己创建。

### 2. 把 eno1 的入口流量重定向到 ifb0

```sh
# 给 eno1 加上入口 qdisc
tc qdisc add dev eno1 handle ffff: ingress

# 把 eno1 收到的数据包全部重定向到 ifb0，包括 IPv4 和 IPv6
tc filter add dev eno1 parent ffff: protocol all u32 match u32 0 0 action mirred egress redirect dev ifb0
```

> 直接运行 `tc filter show dev eno1` 只会显示 root 下的 filter。要查看刚才加的这条，需要写成 `tc filter show dev eno1 parent ffff:`。

### 3. 限制下载速度

```sh
tc qdisc add dev ifb0 root tbf rate 100mbit burst 32kbit latency 400ms
```

tbf 是令牌桶过滤器：令牌按固定速度放进桶里，数据包拿到令牌才能发出，拿不到就排队等待。

<figure><a href="/img/posts/tldp-tbf-qdisc.png"><img src="/img/posts/tldp-tbf-qdisc.png" width="433" height="514" alt="令牌桶过滤器的工作过程"></a><figcaption>图：Martin A. Brown，<a href="https://tldp.org/HOWTO/Traffic-Control-HOWTO/classless-qdiscs.html">Traffic Control HOWTO</a>，<a href="https://www.gnu.org/licenses/old-licenses/fdl-1.1.html">GFDL 1.1</a></figcaption></figure>

对应到命令的参数：`rate` 是放入令牌的速度，也就是限速值；`burst` 是桶的大小，决定一次最多能连续发出多少数据；`latency` 是数据包最多排队多久，预计会超过这个时间的包会被丢弃。其他参数可以查 [cheat.sh/tc](https://cheat.sh/tc)。

### 4. 限制上传速度

```sh
tc qdisc add dev eno1 root tbf rate 50mbit burst 32kbit latency 400ms
```

## 修改和删除规则

调整速度时不用删掉重来，把 `add` 换成 `replace` 即可：

```sh
tc qdisc replace dev ifb0 root tbf rate 80mbit burst 32kbit latency 400ms
```

要取消限速，就删除对应的 qdisc，挂在 `eno1` 入口上的重定向规则会一起删除：

```sh
tc qdisc del dev eno1 root
tc qdisc del dev eno1 ingress
tc qdisc del dev ifb0 root
```

## 验证效果

- 外网测速：使用 [Speedtest](https://www.speedtest.net/)，Linux 上可以用 speedtest-cli。
- 内网测速：使用 iperf3，另外找一台内网设备（如 Mac Pro）作为服务端。

```sh
# 在 Mac Pro 上启动服务端
iperf3 -s

# 在宿主机上测上传
iperf3 -c <服务器 IP>

# 加上 -R 测下载
iperf3 -c <服务器 IP> -R
```

## 参考资料

- [ArchWiki：Advanced traffic control](https://wiki.archlinux.org/title/Advanced_traffic_control)
- [Traffic Control HOWTO](https://tldp.org/HOWTO/Traffic-Control-HOWTO/)
- [tc filter 用法详解](http://linux-ip.net/gl/tc-filters/tc-filters-node3.html)
- [SUSE：如何关闭 TSO](https://www.suse.com/support/kb/doc/?id=000016894)
